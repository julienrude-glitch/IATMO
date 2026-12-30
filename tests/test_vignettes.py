# Quel Air : vignettes outre-mer, à droite de la carte.
# 30/12/2026 : « Guadeloupe · prév. PM₁₀ » passait sur deux lignes sous sa vignette.
import pytest
import donnees_fictives as DF

NOMS = """(function(){ return [].map.call(document.querySelectorAll('#insets .inset'),function(c,i){ var n = c.querySelector('.nm'), r = document.createRange();
  n.textContent = DROM[i][1]+' · prév. PM₁₀'; r.selectNodeContents(n); var t = r.getBoundingClientRect(), b = c.getBoundingClientRect();
  return {nom:n.textContent, lignes:Math.round((n.clientHeight-4)/parseFloat(getComputedStyle(n).lineHeight)), dans:t.left>=b.left+5 && t.right<=b.right-5}; }); })()"""


@pytest.mark.parametrize("largeur, hauteur", [(1400, 900), (1920, 1080), (1280, 640)])
def test_nom_des_vignettes_sur_une_ligne(ouvrir, largeur, hauteur):
    """Le nom le plus long, avec « prév. PM₁₀ », tient sur une ligne ; les vignettes ne touchent ni l'assistant ni la métropole."""
    t = DF.paris("2026-12-30 11:43"); p = ouvrir(t, DF.branche_donnees(t)); p.pg.set_viewport_size({"width": largeur, "height": hauteur})
    assert p.attendre("document.querySelectorAll('#insets .inset').length===5"), "vignettes absentes"
    noms = p.js(NOMS); assert all(n["lignes"] == 1 and n["dans"] for n in noms), noms
    r = p.js("(function(){ var i = document.getElementById('insets').getBoundingClientRect(), b = document.getElementById('bot').getBoundingClientRect(); return {gauche:innerWidth-i.left, bas:i.bottom, bot:b.height ? b.top : innerHeight}; })()")
    assert r["gauche"] <= p.js("PAD.right") and r["bas"] <= r["bot"], r
    assert p.erreurs == []
