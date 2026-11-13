"""Base de données : joueurs, sessions et historique des parties.

- En ligne (variable d'environnement DATABASE_URL définie) : PostgreSQL.
- Sur ton PC : fichier SQLite casino.db, rien à installer.
"""

import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import threading
import time

DOSSIER = os.path.dirname(os.path.abspath(__file__))
CHEMIN_BASE = os.path.join(DOSSIER, "casino.db")

# Fichier .env (jamais envoyé sur GitHub) : lignes NOM=valeur, ex. DATABASE_URL=postgresql://...
_env = os.path.join(DOSSIER, ".env")
if os.path.exists(_env):
    with open(_env, encoding="utf-8-sig") as f:
        for _ligne in f:
            _nom, _, _val = _ligne.strip().partition("=")
            if _nom and _val and not _nom.startswith("#"):
                os.environ.setdefault(_nom.strip(), _val.strip().strip('"').strip("'"))

DATABASE_URL = os.environ.get("DATABASE_URL")
POSTGRES = bool(DATABASE_URL)
CREDITS_DEPART = 1000
SEUIL_RECHARGE = 100
DUREE_SESSION = 30 * 24 * 3600
# Pseudos qui ont accès au panel organisateur (/admin), séparés par des virgules. Ex. : ADMINS=naps
ADMINS = {p.strip().lower() for p in os.environ.get("ADMINS", "").split(",") if p.strip()}

# Un seul verrou pour toute la base : chaque action de jeu (lire solde -> jouer -> sauver)
# est atomique, impossible de miser deux fois le même crédit en cliquant très vite.
VERROU = threading.RLock()

SCHEMA_SQLITE = """
CREATE TABLE IF NOT EXISTS joueurs (
    id       INTEGER PRIMARY KEY,
    pseudo   TEXT UNIQUE COLLATE NOCASE NOT NULL,
    sel      BLOB NOT NULL,
    hash     BLOB NOT NULL,
    credits  INTEGER NOT NULL,
    etat     TEXT NOT NULL DEFAULT '{}',
    cree_le  REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
    jeton     TEXT PRIMARY KEY,
    joueur_id INTEGER NOT NULL REFERENCES joueurs(id),
    cree_le   REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS parties (
    id        INTEGER PRIMARY KEY,
    joueur_id INTEGER NOT NULL REFERENCES joueurs(id),
    jeu       TEXT NOT NULL,
    type      TEXT NOT NULL,
    mise      INTEGER NOT NULL,
    gain      INTEGER NOT NULL,
    quand     REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS parties_quand ON parties (quand);
CREATE TABLE IF NOT EXISTS reglages (
    cle     TEXT PRIMARY KEY,
    valeur  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS journal_admin (
    id      INTEGER PRIMARY KEY,
    admin   TEXT NOT NULL,
    action  TEXT NOT NULL,
    quand   REAL NOT NULL
);
"""

SCHEMA_POSTGRES = """
CREATE TABLE IF NOT EXISTS joueurs (
    id       BIGSERIAL PRIMARY KEY,
    pseudo   TEXT NOT NULL,
    sel      BYTEA NOT NULL,
    hash     BYTEA NOT NULL,
    credits  BIGINT NOT NULL,
    etat     TEXT NOT NULL DEFAULT '{}',
    cree_le  DOUBLE PRECISION NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS joueurs_pseudo ON joueurs (lower(pseudo));
CREATE TABLE IF NOT EXISTS sessions (
    jeton     TEXT PRIMARY KEY,
    joueur_id BIGINT NOT NULL REFERENCES joueurs(id),
    cree_le   DOUBLE PRECISION NOT NULL
);
CREATE TABLE IF NOT EXISTS parties (
    id        BIGSERIAL PRIMARY KEY,
    joueur_id BIGINT NOT NULL REFERENCES joueurs(id),
    jeu       TEXT NOT NULL,
    type      TEXT NOT NULL,
    mise      BIGINT NOT NULL,
    gain      BIGINT NOT NULL,
    quand     DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS parties_joueur ON parties (joueur_id);
CREATE INDEX IF NOT EXISTS parties_quand ON parties (quand);
CREATE TABLE IF NOT EXISTS reglages (
    cle     TEXT PRIMARY KEY,
    valeur  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS journal_admin (
    id      BIGSERIAL PRIMARY KEY,
    admin   TEXT NOT NULL,
    action  TEXT NOT NULL,
    quand   DOUBLE PRECISION NOT NULL
);
ALTER TABLE joueurs ADD COLUMN IF NOT EXISTS banni BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE joueurs ADD COLUMN IF NOT EXISTS vu_le DOUBLE PRECISION;
"""

# ------------------------------------------------------------ connexion
if POSTGRES:
    import psycopg
    from psycopg.rows import dict_row

    ErreurUnicite = psycopg.errors.UniqueViolation
    _conn = None

    def _connecter():
        global _conn
        _conn = psycopg.connect(DATABASE_URL, autocommit=True, row_factory=dict_row)
        return _conn

    def _executer(sql, params=()):
        """Exécute une requête (les ? deviennent %s). Se reconnecte si la base a coupé la connexion
        (les bases gratuites se mettent en veille)."""
        sql = sql.replace("?", "%s")
        for essai in range(2):
            try:
                conn = _conn if _conn is not None and not _conn.closed else _connecter()
                return conn.execute(sql, params)
            except (psycopg.OperationalError, psycopg.InterfaceError):
                if essai:
                    raise
                _connecter()

    with VERROU:
        for instruction in SCHEMA_POSTGRES.split(";"):
            if instruction.strip():
                _executer(instruction)
else:
    ErreurUnicite = sqlite3.IntegrityError
    _sqlite = sqlite3.connect(CHEMIN_BASE, check_same_thread=False, isolation_level=None)
    _sqlite.row_factory = sqlite3.Row
    _sqlite.executescript(SCHEMA_SQLITE)
    _colonnes = {c[1] for c in _sqlite.execute("PRAGMA table_info(joueurs)")}
    if "banni" not in _colonnes:
        _sqlite.execute("ALTER TABLE joueurs ADD COLUMN banni INTEGER NOT NULL DEFAULT 0")
    if "vu_le" not in _colonnes:
        _sqlite.execute("ALTER TABLE joueurs ADD COLUMN vu_le REAL")

    def _executer(sql, params=()):
        return _sqlite.execute(sql, params)


def _un(sql, params=()):
    with VERROU:
        ligne = _executer(sql, params).fetchone()
    return dict(ligne) if ligne is not None else None


def _tous(sql, params=()):
    with VERROU:
        return [dict(l) for l in _executer(sql, params).fetchall()]


def _ecrire(sql, params=()):
    with VERROU:
        _executer(sql, params)


# ------------------------------------------------------------ joueurs et sessions
class PseudoPris(Exception):
    pass


def _hacher(mdp, sel):
    return hashlib.pbkdf2_hmac("sha256", mdp.encode(), bytes(sel), 200_000)


def _joueur(ligne):
    if ligne is None:
        return None
    ligne["etat"] = json.loads(ligne["etat"] or "{}")
    ligne.pop("sel", None)
    ligne.pop("hash", None)
    ligne["banni"] = bool(ligne.get("banni"))
    ligne["admin"] = ligne["pseudo"].lower() in ADMINS
    return ligne


def creer_joueur(pseudo, mdp):
    sel = secrets.token_bytes(16)
    try:
        ligne = _un("INSERT INTO joueurs (pseudo, sel, hash, credits, cree_le) VALUES (?, ?, ?, ?, ?) RETURNING id",
                    (pseudo, sel, _hacher(mdp, sel), CREDITS_DEPART, time.time()))
    except ErreurUnicite:
        raise PseudoPris from None
    return ligne["id"]


def verifier(pseudo, mdp):
    """Renvoie l'id du joueur si le mot de passe est bon, sinon None."""
    ligne = _un("SELECT id, sel, hash FROM joueurs WHERE lower(pseudo) = lower(?)", (pseudo,))
    if ligne is None:
        _hacher(mdp, b"x" * 16)  # même durée que si le pseudo existait
        return None
    if not hmac.compare_digest(_hacher(mdp, ligne["sel"]), bytes(ligne["hash"])):
        return None
    _ecrire("UPDATE joueurs SET vu_le = ? WHERE id = ?", (time.time(), ligne["id"]))
    return ligne["id"]


def creer_session(joueur_id):
    jeton = secrets.token_urlsafe(32)
    _ecrire("INSERT INTO sessions (jeton, joueur_id, cree_le) VALUES (?, ?, ?)", (jeton, joueur_id, time.time()))
    return jeton


def supprimer_session(jeton):
    _ecrire("DELETE FROM sessions WHERE jeton = ?", (jeton,))


def joueur_par_jeton(jeton):
    return _joueur(_un("SELECT j.* FROM sessions s JOIN joueurs j ON j.id = s.joueur_id "
                       "WHERE s.jeton = ? AND s.cree_le > ? AND NOT j.banni",
                       (jeton, time.time() - DUREE_SESSION)))


def joueur_par_id(joueur_id):
    return _joueur(_un("SELECT * FROM joueurs WHERE id = ?", (joueur_id,)))


def sauver(joueur_id, credits, etat):
    _ecrire("UPDATE joueurs SET credits = ?, etat = ?, vu_le = ? WHERE id = ?",
            (credits, json.dumps(etat, ensure_ascii=False), time.time(), joueur_id))


def noter_partie(joueur_id, jeu, type_, mise, gain):
    _ecrire("INSERT INTO parties (joueur_id, jeu, type, mise, gain, quand) VALUES (?, ?, ?, ?, ?, ?)",
            (joueur_id, jeu, type_, mise, gain, time.time()))


def classement(n=10):
    return _tous("""
        SELECT j.pseudo, j.credits,
               COALESCE(MAX(p.gain), 0) AS meilleur_gain,
               COUNT(p.id) AS parties
        FROM joueurs j LEFT JOIN parties p ON p.joueur_id = j.id
        WHERE NOT j.banni
        GROUP BY j.id, j.pseudo, j.credits ORDER BY j.credits DESC LIMIT ?""", (n,))


# ------------------------------------------------------------ panel organisateur
def reglage(cle, defaut=""):
    ligne = _un("SELECT valeur FROM reglages WHERE cle = ?", (cle,))
    return ligne["valeur"] if ligne else defaut


def changer_reglage(cle, valeur):
    _ecrire("INSERT INTO reglages (cle, valeur) VALUES (?, ?) "
            "ON CONFLICT (cle) DO UPDATE SET valeur = excluded.valeur", (cle, valeur))


def journaliser(admin, action):
    _ecrire("INSERT INTO journal_admin (admin, action, quand) VALUES (?, ?, ?)", (admin, action, time.time()))


def journal(n=100):
    return _tous("SELECT admin, action, quand FROM journal_admin ORDER BY id DESC LIMIT ?", (n,))


def est_banni(pseudo):
    ligne = _un("SELECT banni FROM joueurs WHERE lower(pseudo) = lower(?)", (pseudo,))
    return bool(ligne and ligne["banni"])


def statistiques():
    maintenant = time.time()
    jour = maintenant - 24 * 3600
    g = _un("""SELECT COUNT(*) AS joueurs,
                      COALESCE(SUM(CASE WHEN cree_le > ? THEN 1 ELSE 0 END), 0) AS nouveaux_24h,
                      COALESCE(SUM(CASE WHEN banni THEN 1 ELSE 0 END), 0) AS bannis,
                      COALESCE(SUM(credits), 0) AS credits_en_circulation
               FROM joueurs""", (jour,))
    p = _un("""SELECT COUNT(*) AS parties, COALESCE(SUM(mise), 0) AS mises, COALESCE(SUM(gain), 0) AS gains,
                      COUNT(DISTINCT CASE WHEN quand > ? THEN joueur_id END) AS actifs_24h,
                      COALESCE(SUM(CASE WHEN quand > ? THEN 1 ELSE 0 END), 0) AS parties_24h
               FROM parties""", (jour, jour))
    par_jeu = _tous("""SELECT jeu, COUNT(*) AS parties, COALESCE(SUM(mise), 0) AS mises,
                              COALESCE(SUM(gain), 0) AS gains, COUNT(DISTINCT joueur_id) AS joueurs
                       FROM parties GROUP BY jeu ORDER BY SUM(mise) DESC""")
    # activité des 14 derniers jours (regroupée en Python : pareil en SQLite et PostgreSQL)
    jours = {}
    for l in _tous("SELECT quand, mise, gain FROM parties WHERE quand > ?", (maintenant - 14 * 24 * 3600,)):
        d = jours.setdefault(time.strftime("%Y-%m-%d", time.localtime(l["quand"])),
                             {"parties": 0, "mises": 0, "gains": 0})
        d["parties"] += 1
        d["mises"] += l["mise"]
        d["gains"] += l["gain"]
    activite = []
    for i in range(13, -1, -1):
        cle = time.strftime("%Y-%m-%d", time.localtime(maintenant - i * 24 * 3600))
        activite.append({"jour": cle, **jours.get(cle, {"parties": 0, "mises": 0, "gains": 0})})
    return {**g, **p, "par_jeu": par_jeu, "activite": activite}


def liste_joueurs(recherche="", tri="credits", n=200):
    ordre = {"credits": "j.credits DESC", "recent": "j.cree_le DESC", "actif": "COALESCE(j.vu_le, 0) DESC",
             "mises": "mises DESC", "pseudo": "lower(j.pseudo)"}.get(tri, "j.credits DESC")
    lignes = _tous(f"""
        SELECT j.id, j.pseudo, j.credits, j.cree_le, j.vu_le, j.banni,
               COUNT(p.id) AS parties, COALESCE(SUM(p.mise), 0) AS mises, COALESCE(SUM(p.gain), 0) AS gains
        FROM joueurs j LEFT JOIN parties p ON p.joueur_id = j.id
        WHERE lower(j.pseudo) LIKE ?
        GROUP BY j.id, j.pseudo, j.credits, j.cree_le, j.vu_le, j.banni
        ORDER BY {ordre} LIMIT ?""", ("%" + recherche.lower() + "%", n))
    for l in lignes:
        l["banni"] = bool(l["banni"])
        l["admin"] = l["pseudo"].lower() in ADMINS
    return lignes


def fiche_joueur(joueur_id):
    j = joueur_par_id(joueur_id)
    if j is None:
        return None
    j["par_jeu"] = _tous("""SELECT jeu, COUNT(*) AS parties, COALESCE(SUM(mise), 0) AS mises,
                                   COALESCE(SUM(gain), 0) AS gains, COALESCE(MAX(gain), 0) AS meilleur
                            FROM parties WHERE joueur_id = ? GROUP BY jeu ORDER BY COUNT(*) DESC""", (joueur_id,))
    j["historique"] = _tous("SELECT jeu, type, mise, gain, quand FROM parties WHERE joueur_id = ? "
                            "ORDER BY id DESC LIMIT 60", (joueur_id,))
    j["sessions"] = _un("SELECT COUNT(*) AS n FROM sessions WHERE joueur_id = ? AND cree_le > ?",
                        (joueur_id, time.time() - DUREE_SESSION))["n"]
    j["en_cours"] = sorted(k for k, e in j["etat"].items()
                           if isinstance(e, dict) and any(e.get(c) for c in ("fs", "atelier", "main", "partie")))
    j.pop("etat")
    return j


def parties_recentes(n=50, jeu=None):
    filtre, params = ("WHERE p.jeu = ?", (jeu, n)) if jeu else ("", (n,))
    return _tous(f"""SELECT p.id, j.pseudo, p.jeu, p.type, p.mise, p.gain, p.quand
                     FROM parties p JOIN joueurs j ON j.id = p.joueur_id {filtre}
                     ORDER BY p.id DESC LIMIT ?""", params)


def modifier_credits(joueur_id, credits):
    _ecrire("UPDATE joueurs SET credits = ? WHERE id = ?", (credits, joueur_id))


def bannir(joueur_id, oui):
    with VERROU:
        _ecrire("UPDATE joueurs SET banni = ? WHERE id = ?", (bool(oui), joueur_id))
        if oui:
            _ecrire("DELETE FROM sessions WHERE joueur_id = ?", (joueur_id,))


def changer_mdp(joueur_id, mdp):
    sel = secrets.token_bytes(16)
    with VERROU:
        _ecrire("UPDATE joueurs SET sel = ?, hash = ? WHERE id = ?", (sel, _hacher(mdp, sel), joueur_id))
        _ecrire("DELETE FROM sessions WHERE joueur_id = ?", (joueur_id,))


def vider_etat(joueur_id):
    _ecrire("UPDATE joueurs SET etat = '{}' WHERE id = ?", (joueur_id,))


def supprimer_joueur(joueur_id):
    with VERROU:
        for table in ("parties", "sessions"):
            _ecrire(f"DELETE FROM {table} WHERE joueur_id = ?", (joueur_id,))
        _ecrire("DELETE FROM joueurs WHERE id = ?", (joueur_id,))
