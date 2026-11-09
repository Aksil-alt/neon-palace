"""
Néon Palace - casino de démonstration en crédits fictifs (aucun argent réel).

Lancer : clic droit sur ce fichier -> Run 'main'  (ou : py main.py)
Puis ouvrir http://127.0.0.1:8000 (le navigateur s'ouvre tout seul).
"""

import os
import re
import threading
import webbrowser

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import donnees as db
from jeux import hotte_magique as hotte

DOSSIER = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(DOSSIER, "static")
PSEUDO_VALIDE = re.compile(r"^[A-Za-z0-9_\-]{3,20}$")

app = FastAPI(title="Néon Palace")
app.mount("/static", StaticFiles(directory=STATIC), name="static")


# ------------------------------------------------------------ pages
@app.get("/", include_in_schema=False)
def page_accueil():
    return FileResponse(os.path.join(STATIC, "index.html"))


@app.get("/jeu/hotte-magique", include_in_schema=False)
def page_hotte():
    return FileResponse(os.path.join(STATIC, "hotte.html"))


# ------------------------------------------------------------ comptes
class Identifiants(BaseModel):
    pseudo: str
    mdp: str


def _connecter(response, joueur_id):
    jeton = db.creer_session(joueur_id)
    response.set_cookie("session", jeton, httponly=True, samesite="lax", max_age=db.DUREE_SESSION)


def _public(j):
    return {"pseudo": j["pseudo"], "credits": j["credits"]}


def joueur_requis(request):
    jeton = request.cookies.get("session")
    j = db.joueur_par_jeton(jeton) if jeton else None
    if j is None:
        raise HTTPException(401, "Connecte-toi pour jouer.")
    return j


@app.post("/api/inscription")
def inscription(d: Identifiants, response: Response):
    pseudo = d.pseudo.strip()
    if not PSEUDO_VALIDE.match(pseudo):
        raise HTTPException(400, "Pseudo : 3 à 20 caractères (lettres, chiffres, _ ou -).")
    if len(d.mdp) < 6:
        raise HTTPException(400, "Mot de passe : 6 caractères minimum.")
    try:
        joueur_id = db.creer_joueur(pseudo, d.mdp)
    except db.PseudoPris:
        raise HTTPException(400, "Ce pseudo est déjà pris.")
    _connecter(response, joueur_id)
    return {"pseudo": pseudo, "credits": db.CREDITS_DEPART}


@app.post("/api/connexion")
def connexion(d: Identifiants, response: Response):
    joueur_id = db.verifier(d.pseudo.strip(), d.mdp)
    if joueur_id is None:
        raise HTTPException(400, "Pseudo ou mot de passe incorrect.")
    _connecter(response, joueur_id)
    return _public(db.joueur_par_id(joueur_id))


@app.post("/api/deconnexion")
def deconnexion(request: Request, response: Response):
    jeton = request.cookies.get("session")
    if jeton:
        db.supprimer_session(jeton)
    response.delete_cookie("session")
    return {"ok": True}


@app.get("/api/moi")
def moi(request: Request):
    jeton = request.cookies.get("session")
    j = db.joueur_par_jeton(jeton) if jeton else None
    return _public(j) if j else None


@app.post("/api/recharger")
def recharger(request: Request):
    with db.VERROU:
        j = joueur_requis(request)
        if j["credits"] >= db.SEUIL_RECHARGE:
            raise HTTPException(400, f"Recharge possible sous {db.SEUIL_RECHARGE} crédits.")
        if hotte.bonus_en_cours(j["etat"].get("hotte", {})):
            raise HTTPException(400, "Termine d'abord ton bonus en cours.")
        db.sauver(j["id"], db.CREDITS_DEPART, j["etat"])
    return {"credits": db.CREDITS_DEPART}


@app.get("/api/classement")
def classement():
    return db.classement()


# ------------------------------------------------------------ La Hotte Magique
class Lancer(BaseModel):
    mise: int
    mode: str | None = None


class Achat(BaseModel):
    offre: str
    mise: int


class Ouverture(BaseModel):
    boite: int


@app.get("/api/hotte/infos")
def hotte_infos():
    return hotte.infos()


@app.get("/api/hotte/etat")
def hotte_etat(request: Request):
    j = joueur_requis(request)
    etat = j["etat"].get("hotte") or hotte.etat_vide()
    return {"credits": j["credits"], **hotte.etat_public(etat)}


def _action_hotte(request, fonction, *args):
    """Lit le joueur, applique l'action du jeu et sauvegarde, le tout sous verrou."""
    with db.VERROU:
        j = joueur_requis(request)
        etat = j["etat"].setdefault("hotte", hotte.etat_vide())
        try:
            credits, rep = fonction(etat, j["credits"], *args)
        except hotte.ErreurJeu as e:
            raise HTTPException(400, str(e))
        db.sauver(j["id"], credits, j["etat"])
        return j["id"], rep


@app.post("/api/hotte/lancer")
def hotte_lancer(d: Lancer, request: Request):
    joueur_id, rep = _action_hotte(request, hotte.lancer, d.mise, d.mode)
    db.noter_partie(joueur_id, "hotte", rep["type"], rep["cout"], rep["gain"])
    return rep


@app.post("/api/hotte/acheter")
def hotte_acheter(d: Achat, request: Request):
    joueur_id, rep = _action_hotte(request, hotte.acheter, d.offre, d.mise)
    db.noter_partie(joueur_id, "hotte", "achat:" + d.offre, rep["prix"], 0)
    return rep


@app.post("/api/hotte/atelier")
def hotte_atelier(d: Ouverture, request: Request):
    joueur_id, rep = _action_hotte(request, hotte.ouvrir_atelier, d.boite)
    if rep["fini"]:
        db.noter_partie(joueur_id, "hotte", "atelier", 0, rep["gain"])
    return rep


if __name__ == "__main__":
    import uvicorn

    threading.Timer(1.5, lambda: webbrowser.open("http://127.0.0.1:8000")).start()
    uvicorn.run(app, host="127.0.0.1", port=8000)
