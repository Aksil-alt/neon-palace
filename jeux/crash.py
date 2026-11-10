"""Crash : le multiplicateur monte, il faut encaisser avant qu'il n'explose.
Point de crash tiré à l'avance sur le serveur : P(crash >= x) = 0,97 / x  -> taux de retour 97 %."""

import math
import random
import time

from .commun import ErreurJeu, arrondi_bas, verifier_mise

VITESSE = 0.07          # multiplicateur = e^(VITESSE * secondes)
CRASH_MAX = 1000.0
AVANTAGE = 0.97


def multiplicateur(secondes):
    return arrondi_bas(math.exp(VITESSE * max(0.0, secondes)))


def temps_pour(mult):
    return math.log(mult) / VITESSE


def tirer_crash():
    x = AVANTAGE / (1 - random.random())
    return 1.0 if x < 1 else min(CRASH_MAX, arrondi_bas(x))


def lancer(etat, credits, mise, auto=None):
    if etat.get("partie"):
        raise ErreurJeu("Une partie est déjà en cours.")
    verifier_mise(mise, credits)
    if auto is not None and not 1.01 <= auto <= CRASH_MAX:
        raise ErreurJeu("Encaissement auto : entre 1,01 et 1000.")
    credits -= mise
    etat["partie"] = {"mise": mise, "crash": tirer_crash(), "debut": time.time(),
                      "auto": arrondi_bas(auto) if auto else None}
    return suivre(etat, credits)


def suivre(etat, credits, encaisser=False):
    p = etat.get("partie")
    if not p:
        if encaisser:
            raise ErreurJeu("Aucune partie en cours.")
        return credits, {"etat": "attente", "credits": credits, "historique": etat.get("historique", [])}
    ecoule = time.time() - p["debut"]
    m, crash, auto = multiplicateur(ecoule), p["crash"], p["auto"]

    if auto and auto <= crash and ecoule >= temps_pour(auto):
        return _fin(etat, credits, auto)
    if m >= crash:
        return _fin(etat, credits, None)
    if encaisser:
        return _fin(etat, credits, m)
    return credits, {"etat": "en_cours", "mult": m, "ecoule": ecoule, "mise": p["mise"],
                     "auto": auto, "credits": credits}


def _fin(etat, credits, encaisse):
    p = etat["partie"]
    etat["partie"] = None
    gain = math.floor(p["mise"] * encaisse) if encaisse else 0
    credits += gain
    historique = etat.setdefault("historique", [])
    historique.insert(0, p["crash"])
    del historique[20:]
    return credits, {"etat": "fini", "crash": p["crash"], "encaisse": encaisse, "gain": gain,
                     "mise": p["mise"], "credits": credits, "historique": historique,
                     "partie": {"mise": p["mise"], "gain": gain}}
