"""Outils partagés par tous les jeux."""

import math

MISE_MIN, MISE_MAX = 1, 5000


class ErreurJeu(Exception):
    """Action refusée (mise invalide, pas assez de crédits...)."""


def verifier_mise(mise, credits):
    if not isinstance(mise, int) or not MISE_MIN <= mise <= MISE_MAX:
        raise ErreurJeu(f"La mise doit être entre {MISE_MIN} et {MISE_MAX}.")
    if mise > credits:
        raise ErreurJeu("Pas assez de crédits.")


def arrondi_bas(x, decimales=2):
    """Arrondi vers le bas, sans les erreurs de flottants (2.3 * 100 = 229.999...)."""
    f = 10 ** decimales
    return math.floor(round(x * f, 6)) / f
