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
DATABASE_URL = os.environ.get("DATABASE_URL")
POSTGRES = bool(DATABASE_URL)
CREDITS_DEPART = 1000
SEUIL_RECHARGE = 100
DUREE_SESSION = 30 * 24 * 3600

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
    return ligne["id"] if hmac.compare_digest(_hacher(mdp, ligne["sel"]), bytes(ligne["hash"])) else None


def creer_session(joueur_id):
    jeton = secrets.token_urlsafe(32)
    _ecrire("INSERT INTO sessions (jeton, joueur_id, cree_le) VALUES (?, ?, ?)", (jeton, joueur_id, time.time()))
    return jeton


def supprimer_session(jeton):
    _ecrire("DELETE FROM sessions WHERE jeton = ?", (jeton,))


def joueur_par_jeton(jeton):
    return _joueur(_un("SELECT j.* FROM sessions s JOIN joueurs j ON j.id = s.joueur_id "
                       "WHERE s.jeton = ? AND s.cree_le > ?", (jeton, time.time() - DUREE_SESSION)))


def joueur_par_id(joueur_id):
    return _joueur(_un("SELECT * FROM joueurs WHERE id = ?", (joueur_id,)))


def sauver(joueur_id, credits, etat):
    _ecrire("UPDATE joueurs SET credits = ?, etat = ? WHERE id = ?",
            (credits, json.dumps(etat, ensure_ascii=False), joueur_id))


def noter_partie(joueur_id, jeu, type_, mise, gain):
    _ecrire("INSERT INTO parties (joueur_id, jeu, type, mise, gain, quand) VALUES (?, ?, ?, ?, ?, ?)",
            (joueur_id, jeu, type_, mise, gain, time.time()))


def classement(n=10):
    return _tous("""
        SELECT j.pseudo, j.credits,
               COALESCE(MAX(p.gain), 0) AS meilleur_gain,
               COUNT(p.id) AS parties
        FROM joueurs j LEFT JOIN parties p ON p.joueur_id = j.id
        GROUP BY j.id, j.pseudo, j.credits ORDER BY j.credits DESC LIMIT ?""", (n,))
