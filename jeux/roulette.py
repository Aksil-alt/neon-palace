"""Roulette européenne (un seul zéro) : taux de retour 97,3 %."""

import random

from .commun import ErreurJeu

ROUGES = {1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36}
ORDRE_ROUE = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10,
              5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26]
MISE_TOTALE_MAX = 10_000

# Paris possibles -> paiement (x la mise, mise comprise)
CLES = {f"n{i}" for i in range(37)} | {"rouge", "noir", "pair", "impair", "manque", "passe",
                                       "d1", "d2", "d3", "c1", "c2", "c3"}


def couleur(n):
    return "vert" if n == 0 else ("rouge" if n in ROUGES else "noir")


def paris_gagnants(n):
    g = {f"n{n}": 36}
    if n == 0:
        return g
    g[couleur(n)] = 2
    g["pair" if n % 2 == 0 else "impair"] = 2
    g["manque" if n <= 18 else "passe"] = 2
    g[f"d{(n - 1) // 12 + 1}"] = 3
    g[f"c{(n - 1) % 3 + 1}"] = 3
    return g


def tourner(etat, credits, paris):
    if not paris:
        raise ErreurJeu("Place au moins un jeton sur la table.")
    total = 0
    for cle, valeur in paris.items():
        if cle not in CLES:
            raise ErreurJeu("Pari inconnu.")
        if not isinstance(valeur, int) or valeur <= 0:
            raise ErreurJeu("Mise invalide.")
        total += valeur
    if total > MISE_TOTALE_MAX:
        raise ErreurJeu(f"Mise totale maximum : {MISE_TOTALE_MAX}.")
    if total > credits:
        raise ErreurJeu("Pas assez de crédits.")

    n = random.randrange(37)
    gagnants = paris_gagnants(n)
    gain = sum(v * gagnants[k] for k, v in paris.items() if k in gagnants)
    credits += gain - total
    historique = etat.setdefault("historique", [])
    historique.insert(0, n)
    del historique[15:]
    return credits, {"numero": n, "couleur": couleur(n), "gain": gain, "mise": total,
                     "gagnants": sorted(gagnants), "credits": credits, "historique": historique,
                     "partie": {"mise": total, "gain": gain}}
