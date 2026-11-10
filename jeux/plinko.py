"""Plinko : la bille rebondit sur 12 rangées de picots (gauche/droite au hasard).
Taux de retour ≈ 99 % pour chaque niveau de risque (vérifiable avec : py -m jeux.plinko)."""

import math
import random
from math import comb

from .commun import ErreurJeu, verifier_mise

RANGEES = 12
TABLES = {
    "faible": [10, 3, 1.6, 1.4, 1.1, 1, 0.5, 1, 1.1, 1.4, 1.6, 3, 10],
    "moyen":  [33, 11, 4, 2, 1.1, 0.6, 0.3, 0.6, 1.1, 2, 4, 11, 33],
    "eleve":  [170, 24, 8.1, 2, 0.7, 0.2, 0.2, 0.2, 0.7, 2, 8.1, 24, 170],
}


def taux_retour(risque):
    return sum(comb(RANGEES, k) * m for k, m in enumerate(TABLES[risque])) / 2 ** RANGEES


def lacher(etat, credits, mise, risque):
    if risque not in TABLES:
        raise ErreurJeu("Niveau de risque inconnu.")
    verifier_mise(mise, credits)
    chemin = [random.randrange(2) for _ in range(RANGEES)]   # 0 = gauche, 1 = droite
    case = sum(chemin)
    mult = TABLES[risque][case]
    gain = math.floor(round(mise * mult, 6))
    credits += gain - mise
    return credits, {"chemin": chemin, "case": case, "mult": mult, "gain": gain, "mise": mise,
                     "credits": credits, "partie": {"mise": mise, "gain": gain}}


if __name__ == "__main__":
    for r in TABLES:
        print(f"{r:<7}: rend {100 * taux_retour(r):.2f} %")
