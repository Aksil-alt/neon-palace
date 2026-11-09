"""
La Hotte Magique - logique du jeu côté serveur (crédits fictifs, aucun argent réel).

Les maths (symboles, gains, tours gratuits, atelier, offres) sont reprises telles quelles
de la version pygame (PyCharmMiscProject/machine_a_sous.py). Tous les tirages se font ici,
sur le serveur : le navigateur ne fait qu'afficher le résultat.

Simulation du taux de retour : py -m jeux.hotte_magique --sim
"""

import random
import sys
# ============================================================ MATHS DU JEU
NB_ROULEAUX, NB_RANGEES = 5, 3
MISES = [10, 20, 50, 100, 200, 500]
CREDITS_DEPART = 1000

JOKER, CADEAU, TRAINEAU = "⭐", "🎁", "🛷"
REGULIERS = ["🍭", "🔔", "🧦", "⛄", "🦌", "🎅"]

# Gains pour 3 / 4 / 5 symboles alignés (x mise par ligne)
PAIEMENTS = {
    "🍭": (6, 16, 32),
    "🔔": (7, 20, 40),
    "🧦": (10, 26, 50),
    "⛄": (16, 40, 80),
    "🦌": (26, 65, 160),
    "🎅": (50, 130, 320),
    JOKER: (50, 130, 320),
}
POIDS = {"🍭": 30, "🔔": 28, "🧦": 24, "⛄": 18, "🦌": 14, "🎅": 8,
         JOKER: 5, CADEAU: 4, TRAINEAU: 7}
ROULEAUX_TRAINEAU = (0, 2, 4)

GAINS_CADEAU = {3: (2, 8), 4: (5, 12), 5: (20, 15)}  # nb -> (x mise, tours gratuits)
TOURS_RELANCE = 5
MULTI_MAX = 10
PRIX_BONUS = 26               # x la mise
TOURS_BONUS_ACHETE = 10
CONTENU_ATELIER = [1, 1, 2, 2, 3, 3, 5, 10, 20, "x2", "FIN", "FIN"]  # x la mise
PALIERS_GAIN = [(15, "GROS GAIN !"), (40, "MÉGA GAIN !"), (100, "ÉNORME GAIN !")]

LIGNES = [
    [1, 1, 1, 1, 1], [0, 0, 0, 0, 0], [2, 2, 2, 2, 2],
    [0, 1, 2, 1, 0], [2, 1, 0, 1, 2], [0, 0, 1, 2, 2],
    [2, 2, 1, 0, 0], [1, 0, 0, 0, 1], [1, 2, 2, 2, 1],
    [0, 1, 1, 1, 0],
]

POIDS_CADEAU_CHASSE = 9      # mode "Chasse aux cadeaux" : bien plus de 🎁
JOKERS_PLUIE = 2             # mode "Pluie de jokers" : jokers garantis par tour

_TIRAGES = {}


def tirer_symbole(rouleau, fs=False, mode=None):
    cle = (rouleau, fs, mode)
    if cle not in _TIRAGES:
        noms = [s for s in POIDS
                if s != TRAINEAU or (rouleau in ROULEAUX_TRAINEAU and not fs)]
        poids = [POIDS_CADEAU_CHASSE if (s == CADEAU and mode == "chasse") else POIDS[s] for s in noms]
        _TIRAGES[cle] = (noms, poids)
    noms, poids = _TIRAGES[cle]
    return random.choices(noms, weights=poids)[0]


def tirer_grille(fs=False, mode=None):
    """grille[rouleau][rangée]"""
    grille = [[tirer_symbole(r, fs, mode) for _ in range(NB_RANGEES)] for r in range(NB_ROULEAUX)]
    if mode == "jokers":
        cases = [(r, l) for r in (1, 2, 3) for l in range(NB_RANGEES)]
        for r, l in random.sample(cases, JOKERS_PLUIE):
            grille[r][l] = JOKER
    return grille


def appliquer_collants(grille, collants):
    """Tours gratuits 'Nuit étoilée' : les jokers déjà tombés restent en place."""
    for r, l in collants:
        grille[r][l] = JOKER
    collants.update((r, l) for r in range(NB_ROULEAUX) for l in range(NB_RANGEES) if grille[r][l] == JOKER)
    return grille


def evaluer_ligne(symboles):
    """Renvoie (symbole, nombre aligné, multiplicateur) ou (None, 0, 0)."""
    jokers = 0
    for s in symboles:
        if s != JOKER:
            break
        jokers += 1
    meilleur = (None, 0, 0)
    if jokers >= 3:
        meilleur = (JOKER, jokers, PAIEMENTS[JOKER][jokers - 3])
    base = next((s for s in symboles if s != JOKER), None)
    if base in PAIEMENTS:
        compte = 0
        for s in symboles:
            if s in (base, JOKER):
                compte += 1
            else:
                break
        if compte >= 3 and PAIEMENTS[base][compte - 3] > meilleur[2]:
            meilleur = (base, compte, PAIEMENTS[base][compte - 3])
    return meilleur


def calculer_gains(grille, mise, fs=False):
    mise_ligne = mise / len(LIGNES)
    total = 0
    lignes = []
    for i, ligne in enumerate(LIGNES):
        sym, nb, mult = evaluer_ligne([grille[r][ligne[r]] for r in range(NB_ROULEAUX)])
        if sym:
            g = mult * mise_ligne
            total += g
            lignes.append({"ligne": i, "nb": nb, "symbole": sym, "gain": g,
                           "cases": [(r, ligne[r]) for r in range(nb)]})
    cadeaux = [(r, l) for r in range(NB_ROULEAUX) for l in range(NB_RANGEES)
               if grille[r][l] == CADEAU]
    traineaux = [(r, l) for r in range(NB_ROULEAUX) for l in range(NB_RANGEES)
                 if grille[r][l] == TRAINEAU]
    tours = 0
    if len(cadeaux) >= 3:
        m, t = GAINS_CADEAU[min(len(cadeaux), 5)]
        g = m * mise
        total += g
        tours = TOURS_RELANCE if fs else t
        lignes.append({"ligne": None, "nb": len(cadeaux), "symbole": CADEAU, "gain": g,
                       "cases": cadeaux})
    atelier = len({r for r, _ in traineaux}) >= 3
    return {"gain": total, "lignes": lignes, "cadeaux": cadeaux, "traineaux": traineaux,
            "tours": tours, "atelier": atelier}


def creer_atelier():
    contenu = CONTENU_ATELIER[:]
    random.shuffle(contenu)
    return contenu


def resultat_atelier(contenu):
    total, double = 0, False
    for c in contenu:
        if c == "FIN":
            break
        if c == "x2":
            double = True
        else:
            total += c
    return total * (2 if double else 1)


def simuler_tours_gratuits(mise, nb, variante="classique"):
    total, mult, restants, collants = 0, 1, nb, set()
    while restants:
        restants -= 1
        grille = tirer_grille(True)
        if variante == "nuit":
            appliquer_collants(grille, collants)
        res = calculer_gains(grille, mise, True)
        if res["gain"] > 0:
            total += res["gain"] * mult
            if variante == "classique":
                mult = min(MULTI_MAX, mult + 1)
        restants += res["tours"]
    return total


# Menu "Achat de bonus" : modes (coût par tour = facteur x mise) et achats directs (prix x mise)
OFFRES = [
    {"id": "chasse", "type": "mode", "titre": "CHASSE AUX CADEAUX", "icone": CADEAU, "volatilite": "Élevée",
     "desc": "Chaque tour a 7 fois plus de chances de déclencher les tours gratuits !", "prix": 2.5},
    {"id": "jokers", "type": "mode", "titre": "PLUIE DE JOKERS", "icone": JOKER, "volatilite": "Moyenne",
     "desc": "Chaque tour garantit 2 jokers sur les rouleaux du milieu !", "prix": 3},
    {"id": "atelier", "type": "achat", "titre": "L'ATELIER", "icone": TRAINEAU, "volatilite": "Faible",
     "desc": "Entre directement dans l'atelier et ouvre les cadeaux du Père Noël !", "prix": 24},
    {"id": "fs", "type": "achat", "titre": "TOURS GRATUITS", "icone": "🎅", "volatilite": "Élevée",
     "desc": "10 tours gratuits, le multiplicateur grimpe de +1 à chaque gain (max x10) !", "prix": PRIX_BONUS},
    {"id": "nuit", "type": "achat", "titre": "NUIT ÉTOILÉE", "icone": "🌟", "volatilite": "Très élevée",
     "desc": "10 tours gratuits où chaque joker reste collé jusqu'à la fin du bonus !", "prix": 60},
]
OFFRES_PAR_ID = {o["id"]: o for o in OFFRES}


def retour_tour(mise, mode=None):
    """Gain total d'un lancer (bonus compris) et indicateurs."""
    res = calculer_gains(tirer_grille(False, mode), mise)
    g = res["gain"]
    if res["tours"]:
        g += simuler_tours_gratuits(mise, res["tours"])
    if res["atelier"]:
        g += resultat_atelier(creer_atelier()) * mise
    return g, bool(res["tours"]), res["atelier"]


def simuler(n=200_000, mise=100):
    gagne = nb_fs = nb_atelier = 0
    for _ in range(n):
        g, fs, at = retour_tour(mise)
        gagne += g
        nb_fs += fs
        nb_atelier += at
    print(f"Jeu normal          : rend {100 * gagne / (n * mise):.1f} %   "
          f"(tours gratuits 1/{n / max(nb_fs, 1):.0f}, atelier 1/{n / max(nb_atelier, 1):.0f})")
    for o in OFFRES:
        k = 60_000 if o["type"] == "mode" else 15_000
        if o["id"] in ("chasse", "jokers"):
            total = sum(retour_tour(mise, o["id"])[0] for _ in range(k))
        elif o["id"] == "atelier":
            total = sum(resultat_atelier(creer_atelier()) * mise for _ in range(k))
        else:
            variante = "classique" if o["id"] == "fs" else "nuit"
            total = sum(simuler_tours_gratuits(mise, TOURS_BONUS_ACHETE, variante) for _ in range(k))
        moyenne = total / k / mise
        print(f"{o['titre']:<20}: vaut {moyenne:6.2f}x la mise, prix {o['prix']}x "
              f"-> rend {100 * moyenne / o['prix']:.1f} %  (prix conseillé {moyenne / 0.96:.1f}x)")


# ============================================================ LOGIQUE SERVEUR
# L'état d'un joueur (bonus en cours) est un dict JSON stocké en base :
#   {"fs": None | {...tours gratuits...}, "atelier": None | {...}}

class ErreurJeu(Exception):
    """Action refusée (mise invalide, pas assez de crédits...)."""


def etat_vide():
    return {"fs": None, "atelier": None}


def _fs_public(fs):
    if not fs:
        return None
    return {k: fs[k] for k in ("restants", "mult", "variante", "total", "mise", "joues", "collants")}


def _atelier_public(at):
    if not at:
        return None
    return {k: at[k] for k in ("ouverts", "total", "double", "mise")}


def etat_public(etat):
    return {"fs": _fs_public(etat.get("fs")), "atelier": _atelier_public(etat.get("atelier"))}


def bonus_en_cours(etat):
    return bool(etat.get("fs") or etat.get("atelier"))


def _nouveaux_tours(nb, mise, variante):
    return {"restants": nb, "mult": 1, "variante": variante, "total": 0,
            "mise": mise, "joues": 0, "collants": []}


def _nouvel_atelier(mise):
    return {"contenu": creer_atelier(), "pos": 0, "ouverts": [None] * len(CONTENU_ATELIER),
            "total": 0, "double": False, "mise": mise}


def _lignes_json(lignes, mult=1):
    return [{"ligne": l["ligne"], "nb": l["nb"], "symbole": l["symbole"],
             "gain": round(l["gain"] * mult), "cases": [list(c) for c in l["cases"]]} for l in lignes]


def infos():
    """Tout ce dont l'affichage a besoin (table des gains, offres...)."""
    return {"mises": MISES, "paiements": PAIEMENTS, "lignes": LIGNES, "gains_cadeau": GAINS_CADEAU,
            "paliers": PALIERS_GAIN, "offres": OFFRES, "multi_max": MULTI_MAX,
            "tours_relance": TOURS_RELANCE, "nb_rouleaux": NB_ROULEAUX, "nb_rangees": NB_RANGEES}


def lancer(etat, credits, mise, mode=None):
    """Joue un tour. Renvoie (credits, réponse). Modifie `etat` sur place."""
    if etat.get("atelier"):
        raise ErreurJeu("Termine d'abord l'atelier !")
    if etat.get("fs"):
        return _tour_gratuit(etat, credits)
    if mise not in MISES:
        raise ErreurJeu("Mise invalide.")
    if mode is not None and OFFRES_PAR_ID.get(mode, {}).get("type") != "mode":
        raise ErreurJeu("Mode inconnu.")
    cout = round(mise * OFFRES_PAR_ID[mode]["prix"]) if mode else mise
    if cout > credits:
        raise ErreurJeu("Pas assez de crédits.")

    credits -= cout
    grille = tirer_grille(False, mode)
    res = calculer_gains(grille, mise)
    gain = round(res["gain"])
    credits += gain
    if res["atelier"]:
        etat["atelier"] = _nouvel_atelier(mise)
    if res["tours"]:
        etat["fs"] = _nouveaux_tours(res["tours"], mise, "classique")
    return credits, {"type": "normal", "grille": grille, "lignes": _lignes_json(res["lignes"]),
                     "gain": gain, "cout": cout, "mise": mise, "credits": credits,
                     "tours": res["tours"], "atelier": res["atelier"],
                     "cadeaux": res["cadeaux"], "traineaux": res["traineaux"], "etat": etat_public(etat)}


def _tour_gratuit(etat, credits):
    fs = etat["fs"]
    grille = tirer_grille(True)
    if fs["variante"] == "nuit":
        collants = {tuple(c) for c in fs["collants"]}
        appliquer_collants(grille, collants)
        fs["collants"] = sorted(list(c) for c in collants)
    res = calculer_gains(grille, fs["mise"], True)
    mult = fs["mult"] if fs["variante"] == "classique" else 1
    gain = round(res["gain"] * mult)
    if res["gain"] > 0 and fs["variante"] == "classique":
        fs["mult"] = min(MULTI_MAX, fs["mult"] + 1)
    fs["restants"] += res["tours"] - 1
    fs["joues"] += 1
    fs["total"] += gain
    credits += gain
    fini = fs["restants"] <= 0
    fs_affiche = _fs_public(fs)
    if fini:
        etat["fs"] = None
    return credits, {"type": "gratuit", "grille": grille, "lignes": _lignes_json(res["lignes"], mult),
                     "gain": gain, "cout": 0, "mise": fs["mise"], "credits": credits, "mult": mult,
                     "tours": res["tours"], "atelier": False, "cadeaux": res["cadeaux"], "traineaux": [],
                     "fini": fini, "fs": fs_affiche, "etat": etat_public(etat)}


def acheter(etat, credits, ident, mise):
    """Achat direct d'un bonus depuis le menu. Renvoie (credits, réponse)."""
    offre = OFFRES_PAR_ID.get(ident)
    if not offre or offre["type"] != "achat":
        raise ErreurJeu("Offre inconnue.")
    if bonus_en_cours(etat):
        raise ErreurJeu("Un bonus est déjà en cours.")
    if mise not in MISES:
        raise ErreurJeu("Mise invalide.")
    prix = round(mise * offre["prix"])
    if prix > credits:
        raise ErreurJeu("Pas assez de crédits.")
    credits -= prix
    if ident == "atelier":
        etat["atelier"] = _nouvel_atelier(mise)
    else:
        etat["fs"] = _nouveaux_tours(TOURS_BONUS_ACHETE, mise, "classique" if ident == "fs" else "nuit")
    return credits, {"prix": prix, "credits": credits, "etat": etat_public(etat)}


def ouvrir_atelier(etat, credits, boite):
    """Ouvre un cadeau de l'atelier. Les contenus sortent dans l'ordre tiré au départ :
    quelle que soit la boîte choisie, le résultat a exactement la même valeur que resultat_atelier()."""
    at = etat.get("atelier")
    if not at:
        raise ErreurJeu("Pas d'atelier en cours.")
    if not 0 <= boite < len(at["ouverts"]) or at["ouverts"][boite] is not None:
        raise ErreurJeu("Cadeau déjà ouvert.")
    valeur = at["contenu"][at["pos"]]
    at["pos"] += 1
    at["ouverts"][boite] = valeur
    if valeur == "x2":
        at["double"] = True
    elif valeur != "FIN":
        at["total"] += valeur
    rep = {"valeur": valeur, "fini": valeur == "FIN"}
    if valeur == "FIN":
        gain = at["total"] * (2 if at["double"] else 1) * at["mise"]
        credits += gain
        reste = iter(at["contenu"][at["pos"]:])
        rep.update(gain=gain, revele=[v if v is not None else next(reste) for v in at["ouverts"]])
        etat["atelier"] = None
    rep.update(credits=credits, atelier=_atelier_public(etat.get("atelier")), etat=etat_public(etat))
    return credits, rep


if __name__ == "__main__" and "--sim" in sys.argv:
    simuler()
    sys.exit()
