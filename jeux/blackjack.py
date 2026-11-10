"""Blackjack : le croupier reste sur 17, blackjack payé 3 pour 2, doubler sur 2 cartes.
La carte cachée du croupier ne quitte jamais le serveur avant la fin de la main."""

import random

from .commun import ErreurJeu, verifier_mise

RANGS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"]
ENSEIGNES = ["♠", "♥", "♦", "♣"]
NB_JEUX = 6


def _sabot():
    cartes = [[r, e] for _ in range(NB_JEUX) for r in RANGS for e in ENSEIGNES]
    random.shuffle(cartes)
    return cartes


def _tirer(etat):
    sabot = etat.get("sabot")
    if not sabot or len(sabot) < 60:      # on remélange quand le sabot est presque vide
        sabot = etat["sabot"] = _sabot()
    return sabot.pop()


def valeur(main):
    total = sum(11 if r == "A" else 10 if r in ("10", "J", "Q", "K") else int(r) for r, _ in main)
    as_ = sum(r == "A" for r, _ in main)
    while total > 21 and as_:
        total -= 10
        as_ -= 1
    return total


def est_blackjack(main):
    return len(main) == 2 and valeur(main) == 21


def _vue(m, credits):
    return {"fini": False, "joueur": m["joueur"], "croupier": [m["croupier"][0], None],
            "valeur_joueur": valeur(m["joueur"]), "valeur_croupier": valeur(m["croupier"][:1]),
            "mise": m["mise"], "peut_doubler": len(m["joueur"]) == 2 and credits >= m["mise"],
            "credits": credits}


def etat_public(etat, credits):
    m = etat.get("main")
    return _vue(m, credits) if m else None


def donner(etat, credits, mise):
    if etat.get("main"):
        raise ErreurJeu("Une main est déjà en cours.")
    verifier_mise(mise, credits)
    credits -= mise
    m = {"mise": mise, "joueur": [], "croupier": []}
    for _ in range(2):
        m["joueur"].append(_tirer(etat))
        m["croupier"].append(_tirer(etat))
    etat["main"] = m
    if est_blackjack(m["joueur"]) or est_blackjack(m["croupier"]):
        return _terminer(etat, credits)
    return credits, _vue(m, credits)


def action(etat, credits, quoi):
    m = etat.get("main")
    if not m:
        raise ErreurJeu("Aucune main en cours.")
    if quoi == "tirer":
        m["joueur"].append(_tirer(etat))
        if valeur(m["joueur"]) >= 21:
            return _terminer(etat, credits)
        return credits, _vue(m, credits)
    if quoi == "rester":
        return _terminer(etat, credits)
    if quoi == "doubler":
        if len(m["joueur"]) != 2:
            raise ErreurJeu("On ne peut doubler que sur les 2 premières cartes.")
        if credits < m["mise"]:
            raise ErreurJeu("Pas assez de crédits pour doubler.")
        credits -= m["mise"]
        m["mise"] *= 2
        m["joueur"].append(_tirer(etat))
        return _terminer(etat, credits)
    raise ErreurJeu("Action inconnue.")


def _terminer(etat, credits):
    m = etat["main"]
    etat["main"] = None
    j, c = m["joueur"], m["croupier"]
    bj_j, bj_c = est_blackjack(j), est_blackjack(c)
    if valeur(j) <= 21 and not bj_j and not bj_c:
        while valeur(c) < 17:
            c.append(_tirer(etat))
    vj, vc, mise = valeur(j), valeur(c), m["mise"]
    if bj_j and bj_c:
        resultat, gain = "egalite", mise
    elif bj_j:
        resultat, gain = "blackjack", mise * 5 // 2
    elif bj_c:
        resultat, gain = "perdu", 0
    elif vj > 21:
        resultat, gain = "saute", 0
    elif vc > 21 or vj > vc:
        resultat, gain = "gagne", mise * 2
    elif vj == vc:
        resultat, gain = "egalite", mise
    else:
        resultat, gain = "perdu", 0
    credits += gain
    return credits, {"fini": True, "joueur": j, "croupier": c, "valeur_joueur": vj, "valeur_croupier": vc,
                     "mise": mise, "resultat": resultat, "gain": gain, "credits": credits,
                     "partie": {"mise": mise, "gain": gain}}
