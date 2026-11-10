"""Mines : grille 5x5, on révèle des cases sans tomber sur une bombe.
Multiplicateur = 0,97 / probabilité d'avoir survécu -> taux de retour 97 %.
La position des bombes reste sur le serveur jusqu'à la fin de la partie."""

import math
import random

from .commun import ErreurJeu, arrondi_bas, verifier_mise

TAILLE = 25
AVANTAGE = 0.97


def multiplicateur(mines, revelees):
    if revelees == 0:
        return 1.0
    p = 1.0
    for i in range(revelees):
        p *= (TAILLE - mines - i) / (TAILLE - i)
    return arrondi_bas(AVANTAGE / p)


def _vue(p, credits):
    k = len(p["revelees"])
    m = multiplicateur(p["nb"], k)
    return {"fini": False, "revelees": p["revelees"], "nb": p["nb"], "mise": p["mise"], "mult": m,
            "suivant": multiplicateur(p["nb"], k + 1) if k < TAILLE - p["nb"] else None,
            "gain_potentiel": math.floor(p["mise"] * m) if k else 0, "credits": credits}


def etat_public(etat, credits):
    p = etat.get("partie")
    return _vue(p, credits) if p else None


def commencer(etat, credits, mise, mines):
    if etat.get("partie"):
        raise ErreurJeu("Une partie est déjà en cours.")
    if not isinstance(mines, int) or not 1 <= mines <= 24:
        raise ErreurJeu("Entre 1 et 24 mines.")
    verifier_mise(mise, credits)
    credits -= mise
    etat["partie"] = {"mise": mise, "nb": mines, "mines": random.sample(range(TAILLE), mines), "revelees": []}
    return credits, _vue(etat["partie"], credits)


def reveler(etat, credits, case):
    p = etat.get("partie")
    if not p:
        raise ErreurJeu("Aucune partie en cours.")
    if not isinstance(case, int) or not 0 <= case < TAILLE or case in p["revelees"]:
        raise ErreurJeu("Case invalide.")
    if case in p["mines"]:
        etat["partie"] = None
        return credits, {"fini": True, "boum": case, "mines": p["mines"], "revelees": p["revelees"],
                         "gain": 0, "mise": p["mise"], "credits": credits,
                         "partie": {"mise": p["mise"], "gain": 0}}
    p["revelees"].append(case)
    if len(p["revelees"]) == TAILLE - p["nb"]:      # tout trouvé : encaissement automatique
        return encaisser(etat, credits)
    return credits, _vue(p, credits)


def encaisser(etat, credits):
    p = etat.get("partie")
    if not p:
        raise ErreurJeu("Aucune partie en cours.")
    if not p["revelees"]:
        raise ErreurJeu("Révèle au moins une case avant d'encaisser.")
    etat["partie"] = None
    m = multiplicateur(p["nb"], len(p["revelees"]))
    gain = math.floor(p["mise"] * m)
    credits += gain
    return credits, {"fini": True, "boum": None, "mines": p["mines"], "revelees": p["revelees"],
                     "mult": m, "gain": gain, "mise": p["mise"], "credits": credits,
                     "partie": {"mise": p["mise"], "gain": gain}}
