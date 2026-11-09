"""Base de données SQLite : joueurs, sessions et historique des parties."""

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
CREDITS_DEPART = 1000
SEUIL_RECHARGE = 100
DUREE_SESSION = 30 * 24 * 3600

# Un seul verrou pour toute la base : chaque action de jeu (lire solde -> jouer -> sauver)
# est atomique, impossible de miser deux fois le même crédit en cliquant très vite.
VERROU = threading.RLock()

_conn = sqlite3.connect(CHEMIN_BASE, check_same_thread=False)
_conn.row_factory = sqlite3.Row
with _conn:
    _conn.executescript("""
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
    """)


class PseudoPris(Exception):
    pass


def _hacher(mdp, sel):
    return hashlib.pbkdf2_hmac("sha256", mdp.encode(), sel, 200_000)


def _joueur(ligne):
    if ligne is None:
        return None
    j = dict(ligne)
    j["etat"] = json.loads(j["etat"] or "{}")
    for cle in ("sel", "hash"):
        j.pop(cle, None)
    return j


def creer_joueur(pseudo, mdp):
    sel = secrets.token_bytes(16)
    try:
        with VERROU, _conn:
            cur = _conn.execute(
                "INSERT INTO joueurs (pseudo, sel, hash, credits, cree_le) VALUES (?, ?, ?, ?, ?)",
                (pseudo, sel, _hacher(mdp, sel), CREDITS_DEPART, time.time()))
            return cur.lastrowid
    except sqlite3.IntegrityError:
        raise PseudoPris from None


def verifier(pseudo, mdp):
    """Renvoie l'id du joueur si le mot de passe est bon, sinon None."""
    with VERROU:
        ligne = _conn.execute("SELECT id, sel, hash FROM joueurs WHERE pseudo = ?", (pseudo,)).fetchone()
    if ligne is None:
        _hacher(mdp, b"x" * 16)  # même durée que si le pseudo existait
        return None
    return ligne["id"] if hmac.compare_digest(_hacher(mdp, ligne["sel"]), ligne["hash"]) else None


def creer_session(joueur_id):
    jeton = secrets.token_urlsafe(32)
    with VERROU, _conn:
        _conn.execute("INSERT INTO sessions VALUES (?, ?, ?)", (jeton, joueur_id, time.time()))
    return jeton


def supprimer_session(jeton):
    with VERROU, _conn:
        _conn.execute("DELETE FROM sessions WHERE jeton = ?", (jeton,))


def joueur_par_jeton(jeton):
    with VERROU:
        ligne = _conn.execute(
            "SELECT j.* FROM sessions s JOIN joueurs j ON j.id = s.joueur_id "
            "WHERE s.jeton = ? AND s.cree_le > ?", (jeton, time.time() - DUREE_SESSION)).fetchone()
    return _joueur(ligne)


def joueur_par_id(joueur_id):
    with VERROU:
        return _joueur(_conn.execute("SELECT * FROM joueurs WHERE id = ?", (joueur_id,)).fetchone())


def sauver(joueur_id, credits, etat):
    with VERROU, _conn:
        _conn.execute("UPDATE joueurs SET credits = ?, etat = ? WHERE id = ?",
                      (credits, json.dumps(etat, ensure_ascii=False), joueur_id))


def noter_partie(joueur_id, jeu, type_, mise, gain):
    with VERROU, _conn:
        _conn.execute("INSERT INTO parties (joueur_id, jeu, type, mise, gain, quand) VALUES (?, ?, ?, ?, ?, ?)",
                      (joueur_id, jeu, type_, mise, gain, time.time()))


def classement(n=10):
    with VERROU:
        lignes = _conn.execute("""
            SELECT j.pseudo, j.credits,
                   COALESCE(MAX(p.gain), 0) AS meilleur_gain,
                   COUNT(p.id) AS parties
            FROM joueurs j LEFT JOIN parties p ON p.joueur_id = j.id
            GROUP BY j.id ORDER BY j.credits DESC LIMIT ?""", (n,)).fetchall()
    return [dict(l) for l in lignes]
