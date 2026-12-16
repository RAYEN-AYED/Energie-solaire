"""Tests de bout en bout de Zénith (Playwright, Chromium).

Lancement :  python tests/test_e2e.py
Chaque scénario est joué en desktop (1440x900) et en mobile (390x844, tactile).
À la fin de chaque scénario : aucune erreur console et aucun débordement horizontal.
"""
import re
import sys
import time
from datetime import datetime
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
URL = (ROOT / "index.html").as_uri()
FORMATS = {
    "desktop": dict(viewport={"width": 1440, "height": 900}),
    "mobile": dict(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=2),
}
SCENARIOS = []


def scenario(title):
    def deco(fn):
        SCENARIOS.append((title, fn))
        return fn
    return deco


def is_mobile(page):
    return page.viewport_size["width"] < 800


def tap(page, locator):
    locator.scroll_into_view_if_needed()
    if is_mobile(page):
        locator.tap()
    else:
        locator.click()


def num(text):
    return float(re.sub(r"[^\d,\-]", "", text).replace(",", "."))


def val(page, sel):
    return num(page.locator(sel).inner_text())


def goto_section(page, sel, offset=80):
    page.evaluate(f"""() => {{ const el = document.querySelector('{sel}');
        window.scrollTo({{ top: el.getBoundingClientRect().top + window.scrollY - {offset}, behavior: 'instant' }}); }}""")
    page.wait_for_timeout(250)


def set_range(page, sel, value):
    page.evaluate(f"""() => {{ const r = document.querySelector('{sel}'); r.value = {value};
        r.dispatchEvent(new Event('input', {{ bubbles: true }})); }}""")
    page.wait_for_timeout(120)


def cell(page, i):
    return page.locator(f'.cell[data-i="{i}"]')


def drag_panel_to(page, i):
    """Glisse le panneau du plateau vers la case i du toit."""
    goto_section(page, "#scene", 70)
    b = page.locator("#token").bounding_box()
    page.mouse.move(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
    page.mouse.down()
    goto_section(page, "#scene", 70)
    t = cell(page, i).locator(".slot").bounding_box()
    page.mouse.move(t["x"] + t["width"] / 2, t["y"] + t["height"] / 2, steps=12)
    page.mouse.up()
    page.wait_for_timeout(250)


def drag_job(page, job_id, step):
    card = page.locator(f'.job[data-id="{job_id}"]')
    card.scroll_into_view_if_needed()
    b = card.bounding_box()
    page.mouse.move(b["x"] + 30, b["y"] + 16)
    page.mouse.down()
    page.mouse.move(b["x"] + 44, b["y"] + 24, steps=3)
    page.evaluate(f"""() => document.querySelector('.col[data-step="{step}"]').scrollIntoView({{block: 'nearest', inline: 'nearest'}})""")
    page.wait_for_timeout(100)
    t = page.locator(f'.col[data-step="{step}"]').bounding_box()
    page.mouse.move(t["x"] + t["width"] / 2, t["y"] + 50, steps=14)
    page.mouse.up()
    page.wait_for_timeout(250)


def count(page, step):
    return page.locator(f'.col[data-step="{step}"] .job').count()


# ---------------------------------------------------------------- Scénarios
@scenario("Chargement : titre, indicateurs, toit, flux, devis, chantiers, parc, graphiques")
def t_load(page):
    expect(page).to_have_title(re.compile("Zénith"))
    expect(page.locator("h1")).to_contain_text("au watt près")
    expect(page.locator("#kpiSites")).to_have_text("8")
    expect(page.locator("#kpiJobs")).to_have_text("6")
    assert val(page, "#kpiPower") > 40
    expect(page.locator("#cells .cell")).to_have_count(20)
    expect(page.locator("#cells .cell.on")).to_have_count(12)
    expect(page.locator("#rKwc")).to_have_text("5,10")
    expect(page.locator("#leftTxt")).to_have_text("8")
    assert 1500 < val(page, "#rYear") / 5.1 < 1800
    expect(page.locator("#clockTxt")).to_have_text("12:00")
    assert val(page, "#liveKw") > 3
    expect(page.locator("#orient [aria-checked='true']")).to_have_text("Sud")
    expect(page.locator("#board .col")).to_have_count(4)
    expect(page.locator("#board .job")).to_have_count(7)
    expect(page.locator("#crews .crew.busy")).to_have_count(2)
    expect(page.locator("#parcList .site")).to_have_count(8)
    expect(page.locator("#monthBars .bar")).to_have_count(12)
    expect(page.locator("#donutLegend li")).to_have_count(5)
    expect(page.locator("#dayChart .solLine")).to_have_count(1)
    assert val(page, "#qKwc") > 1


@scenario("Aucun débordement horizontal sur toute la page")
def t_overflow(page):
    for sel in ["#simulateur", "#flow", "#devis", "#chantiers", "#parc", "#chiffres"]:
        goto_section(page, sel)
        assert page.evaluate("document.documentElement.scrollWidth") <= page.viewport_size["width"]


@scenario("Thème clair / sombre mémorisé après rechargement")
def t_theme(page):
    btn = page.locator("#themeBtn")
    expect(btn).to_have_attribute("aria-label", "Passer au thème clair")
    tap(page, btn)
    expect(page.locator("html")).to_have_attribute("data-theme", "light")
    page.wait_for_timeout(700)
    page.reload()
    expect(page.locator("html")).to_have_attribute("data-theme", "light")
    expect(btn).to_have_attribute("aria-label", "Passer au thème sombre")
    page.wait_for_timeout(700)
    bg = page.evaluate("getComputedStyle(document.body).backgroundColor")
    assert bg == "rgb(247, 243, 236)", bg
    tap(page, btn)
    expect(page.locator("html")).to_have_attribute("data-theme", "dark")


@scenario("Navigation : liens d'ancre et menu mobile")
def t_nav(page):
    if is_mobile(page):
        burger = page.locator("#burger")
        expect(page.locator("#nav a").first).not_to_be_visible()
        tap(page, burger)
        expect(burger).to_have_attribute("aria-expanded", "true")
        expect(page.locator("#nav a").first).to_be_visible()
        page.locator("#nav a[href='#parc']").tap()
        expect(burger).to_have_attribute("aria-expanded", "false")
    else:
        page.locator("#nav a[href='#parc']").click()
    page.wait_for_timeout(1000)
    top = page.evaluate("document.getElementById('parc').getBoundingClientRect().top")
    assert -20 < top < 200, top


@scenario("Toit : glisser-déposer d'un panneau, case occupée refusée, retrait")
def t_drag_panel(page):
    before = val(page, "#rYear")
    drag_panel_to(page, 0)
    expect(cell(page, 0)).to_have_class(re.compile(r"\bon\b"))
    expect(page.locator("#cells .cell.on")).to_have_count(13)
    expect(page.locator("#rKwc")).to_have_text(re.compile(r"^5,5[23]$"))
    expect(page.locator("#leftTxt")).to_have_text("7")
    expect(page.locator("#toast")).to_contain_text("Panneau posé")
    assert val(page, "#rYear") > before
    drag_panel_to(page, 8)
    expect(page.locator("#toast")).to_contain_text("déjà un panneau")
    expect(page.locator("#toast")).to_have_class(re.compile("bad"))
    expect(page.locator("#cells .cell.on")).to_have_count(13)
    tap(page, cell(page, 0).locator(".slot"))
    expect(page.locator("#cells .cell.on")).to_have_count(12)
    expect(page.locator("#toast")).to_contain_text("retiré")


@scenario("Toit : cheminée refusée, remplir / vider, clavier")
def t_roof_tools(page):
    goto_section(page, "#scene", 70)
    tap(page, page.locator("#chimneyPoly"))
    expect(page.locator("#toast")).to_contain_text("cheminée")
    tap(page, page.locator("#fillBtn"))
    expect(page.locator("#cells .cell.on")).to_have_count(20)
    expect(page.locator("#rKwc")).to_have_text("8,50")
    expect(page.locator("#token")).to_have_class(re.compile("empty"))
    tap(page, page.locator("#clearBtn"))
    expect(page.locator("#cells .cell.on")).to_have_count(0)
    expect(page.locator("#liveKw")).to_have_text("0,00")
    expect(page.locator("#rRoi")).to_have_text("—")
    page.locator("#token").focus()
    page.keyboard.press("Enter")
    expect(page.locator("#cells .cell.on")).to_have_count(1)
    cell(page, 3).focus()
    page.keyboard.press("Space")
    expect(cell(page, 3)).to_have_class(re.compile(r"\bon\b"))
    expect(cell(page, 3)).to_have_attribute("aria-label", re.compile("panneau"))


@scenario("Course du soleil : heure, ombre de la cheminée, nuit")
def t_sun(page):
    goto_section(page, "#simulateur")
    tap(page, page.locator("#fillBtn"))
    noon = val(page, "#liveKw")
    set_range(page, "#hour", 18)
    expect(page.locator("#clockTxt")).to_have_text("18:00")
    expect(page.locator("#hourOut")).to_have_text("18:00")
    assert page.locator("#shadow").get_attribute("points") != ""
    assert page.locator("#cells .cell.shaded").count() >= 1
    expect(page.locator("#sunTxt")).to_contain_text("à l'ombre")
    assert val(page, "#liveKw") < noon
    set_range(page, "#hour", 8)
    assert page.locator("#cells .cell.shaded").count() >= 1
    set_range(page, "#hour", 20)
    expect(page.locator("#liveKw")).to_have_text("0,00")
    expect(page.locator("#sunTxt")).to_contain_text("Nuit")
    expect(page.locator("#scene")).to_have_class(re.compile("night"))
    expect(page.locator("#flowTxt")).to_contain_text("Nuit")


@scenario("Jouer la journée : animation puis pause")
def t_play(page):
    goto_section(page, "#simulateur")
    set_range(page, "#hour", 6)
    tap(page, page.locator("#playBtn"))
    expect(page.locator("#playBtn")).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#playBtn")).to_contain_text("Pause")
    page.wait_for_timeout(1500)
    tap(page, page.locator("#playBtn"))
    expect(page.locator("#playBtn")).to_have_attribute("aria-pressed", "false")
    h = page.locator("#clockTxt").inner_text()
    assert h > "06:30", h
    page.wait_for_timeout(500)
    expect(page.locator("#clockTxt")).to_have_text(h)


@scenario("Réglages : orientation, inclinaison, mois et batterie recalculent tout")
def t_settings(page):
    goto_section(page, "#simulateur")
    y_sud = val(page, "#rYear")
    tap(page, page.locator("#orient button[data-az='-90']"))
    expect(page.locator("#orient button[data-az='-90']")).to_have_attribute("aria-checked", "true")
    y_est = val(page, "#rYear")
    assert y_est < y_sud, (y_est, y_sud)
    page.locator("#orient button[data-az='-90']").focus()
    page.keyboard.press("ArrowRight")
    expect(page.locator("#orient button[data-az='-45']")).to_have_attribute("aria-checked", "true")
    tap(page, page.locator("#orient button[data-az='0']"))
    set_range(page, "#tilt", 0)
    expect(page.locator("#tiltOut")).to_have_text("0°")
    assert val(page, "#rYear") < y_sud
    set_range(page, "#tilt", 30)
    day_june = val(page, "#dayKwh")
    page.select_option("#month", "11")
    assert val(page, "#dayKwh") < day_june
    expect(page.locator("#parcMonth")).to_have_text("décembre")
    self_b = val(page, "#rSelf")
    page.locator("#battery").uncheck()
    assert val(page, "#rSelf") < self_b
    expect(page.locator("#nBatt")).to_have_text("—")


@scenario("Flux d'énergie et courbe de la journée")
def t_flow(page):
    goto_section(page, "#flow")
    expect(page.locator("#fSolHouse")).to_have_class(re.compile(r"\bon\b"))
    expect(page.locator("#fGridHouse")).not_to_have_class(re.compile(r"\bon\b"))
    set_range(page, "#hour", 20)
    assert page.locator(".fl.on").count() >= 1
    expect(page.locator("#fSolHouse")).not_to_have_class(re.compile(r"\bon\b"))
    goto_section(page, "#dayChart", 200)
    box = page.locator("#dayChart").bounding_box()
    x = box["x"] + box["width"] * (40 + (10 - 5) / 15 * 506) / 560
    if is_mobile(page):
        page.touchscreen.tap(x, box["y"] + box["height"] / 2)
    else:
        page.mouse.click(x, box["y"] + box["height"] / 2)
    expect(page.locator("#clockTxt")).to_have_text(re.compile(r"^(09:45|10:00|10:15)$"))
    assert val(page, "#liveKw") > 1


@scenario("Devis : calcul en direct, batterie, gouvernorat")
def t_devis(page):
    goto_section(page, "#devis")
    k1, t1 = val(page, "#qKwc"), val(page, "#qTotal")
    set_range(page, "#dBill", 600)
    expect(page.locator("#dBillOut")).to_have_text("600 DT")
    k2 = val(page, "#qKwc")
    assert k2 > k1
    t2 = val(page, "#qTotal")
    page.locator("#dBatt").check()
    assert abs(val(page, "#qTotal") - t2 - 4900 * 1.07) < 2
    expect(page.locator("#qBatt")).to_contain_text("4")
    page.select_option("#dGov", "Tozeur")
    assert val(page, "#qKwc") <= k2
    assert val(page, "#qRoi") > 0
    assert t1 > 0


@scenario("Devis : champs manquants et téléphone invalide refusés")
def t_devis_err(page):
    goto_section(page, "#devis")
    tap(page, page.locator("#dSubmit"))
    expect(page.locator("#dErr")).to_have_text("Nom et téléphone à compléter.")
    expect(page.locator("#dName")).to_have_class(re.compile("invalid"))
    page.locator("#dName").fill("Sarra Ben Amor")
    page.locator("#dPhone").fill("12 34")
    tap(page, page.locator("#dSubmit"))
    expect(page.locator("#dErr")).to_contain_text("8 chiffres")
    expect(page.locator("#dName")).not_to_have_class(re.compile("invalid"))
    expect(page.locator("#modal")).to_be_hidden()


@scenario("Devis validé : modale accessible, nouveau chantier, brouillon")
def t_devis_ok(page):
    goto_section(page, "#devis")
    page.locator("#dName").fill("Sarra Ben Amor")
    page.locator("#dPhone").fill("22 345 678")
    page.select_option("#dGov", "Sfax")
    tap(page, page.locator("#dSubmit"))
    expect(page.locator("#modal")).to_be_visible()
    expect(page.locator("#mBody")).to_contain_text("ZN-2613")
    expect(page.locator("#mClose")).to_be_focused()
    page.keyboard.press("Tab")
    expect(page.locator("#mClose")).to_be_focused()
    page.keyboard.press("Escape")
    expect(page.locator("#modal")).to_be_hidden()
    expect(page.locator('.col[data-step="etude"] .job[data-id="ZN-2613"]')).to_contain_text("Sarra Ben Amor")
    expect(page.locator("#kpiJobs")).to_have_text("7")
    expect(page.locator("#dName")).to_have_value("")
    page.reload()
    expect(page.locator("#dGov")).to_have_value("Sfax")
    expect(page.locator('.job[data-id="ZN-2613"]')).to_have_count(1)


@scenario("Devis vers toit : panneaux posés selon la facture")
def t_to_roof(page):
    goto_section(page, "#devis")
    set_range(page, "#dBill", 300)
    n = int(page.locator("#qPanels").inner_text())
    tap(page, page.locator("#toRoof"))
    expect(page.locator("#cells .cell.on")).to_have_count(min(n, 20))
    expect(page.locator("#toast")).to_contain_text("panneaux")
    page.wait_for_timeout(900)
    top = page.evaluate("document.getElementById('simulateur').getBoundingClientRect().top")
    assert -40 < top < 200, top


@scenario("Chantiers : glisser-déposer, équipes et refus quand les 3 sont prises")
def t_board_drag(page):
    goto_section(page, "#chantiers")
    drag_job(page, "ZN-2608", "pose")
    assert count(page, "pose") == 3
    expect(page.locator("#crews .crew.busy")).to_have_count(3)
    expect(page.locator("#toast")).to_contain_text("Équipe Aurore")
    drag_job(page, "ZN-2609", "pose")
    assert count(page, "pose") == 3
    assert count(page, "dossier") == 1
    expect(page.locator("#toast")).to_contain_text("3 équipes")
    drag_job(page, "ZN-2611", "dossier")
    assert count(page, "dossier") == 2 and count(page, "etude") == 1


@scenario("Chantiers : étape suivante, mise en service vers le parc, retour refusé")
def t_board_next(page):
    goto_section(page, "#chantiers")
    tap(page, page.locator('.job[data-id="ZN-2605"] .next'))
    expect(page.locator('.col[data-step="service"] .job[data-id="ZN-2605"]')).to_have_count(1)
    expect(page.locator("#toast")).to_contain_text("mise en service")
    expect(page.locator("#kpiSites")).to_have_text("9")
    expect(page.locator("#kpiJobs")).to_have_text("5")
    expect(page.locator('#parcList .site[data-id="ZN-2605"]')).to_have_count(1)
    expect(page.locator("#crews .crew.busy")).to_have_count(1)
    drag_job(page, "ZN-2605", "pose")
    expect(page.locator("#toast")).to_contain_text("ne revient pas")
    expect(page.locator('.col[data-step="service"] .job[data-id="ZN-2605"]')).to_have_count(1)


@scenario("Chantiers : déplacement au clavier (flèches gauche / droite)")
def t_board_keys(page):
    goto_section(page, "#chantiers")
    page.locator('.job[data-id="ZN-2612"]').focus()
    page.keyboard.press("ArrowRight")
    expect(page.locator('.col[data-step="dossier"] .job[data-id="ZN-2612"]')).to_have_count(1)
    expect(page.locator('.job[data-id="ZN-2612"]')).to_be_focused()
    page.keyboard.press("ArrowLeft")
    expect(page.locator('.col[data-step="etude"] .job[data-id="ZN-2612"]')).to_have_count(1)


@scenario("Parc en direct : recherche, production à l'heure du simulateur")
def t_parc(page):
    goto_section(page, "#parc")
    page.locator("#parcSearch").fill("Sfax")
    expect(page.locator("#parcList .site")).to_have_count(1)
    page.locator("#parcSearch").fill("zzz")
    expect(page.locator("#parcList .site")).to_have_count(0)
    expect(page.locator("#parcEmpty")).to_be_visible()
    page.locator("#parcSearch").fill("")
    expect(page.locator("#parcList .site")).to_have_count(8)
    assert val(page, "#parcKw") > 40
    set_range(page, "#hour", 5)
    expect(page.locator("#parcHour")).to_have_text("05:00")
    expect(page.locator("#parcKw")).to_have_text("0,0")
    expect(page.locator("#parcList .pill.off")).to_have_count(8)


@scenario("Chiffres : info-bulles (survol, toucher, clavier) et mois courant")
def t_charts(page):
    goto_section(page, "#chiffres")
    expect(page.locator("#monthBars .bar.cur")).to_have_count(1)
    expect(page.locator("#monthBars .bar").nth(5)).to_have_class(re.compile("cur"))
    bar = page.locator("#monthBars .bar").nth(6)
    if is_mobile(page):
        bar.tap()
    else:
        bar.hover()
    expect(page.locator("#tip")).to_have_class(re.compile("show"))
    expect(page.locator("#tip")).to_contain_text("Juillet")
    page.locator("#monthBars .bar").nth(0).focus()
    expect(page.locator("#tip")).to_contain_text("Janvier")
    h7 = page.evaluate("document.querySelectorAll('#monthBars .bar i')[6].getBoundingClientRect().height")
    h0 = page.evaluate("document.querySelectorAll('#monthBars .bar i')[0].getBoundingClientRect().height")
    assert h7 > h0 > 0


@scenario("Persistance et réinitialisation de la démo")
def t_persist(page):
    goto_section(page, "#simulateur")
    tap(page, page.locator("#fillBtn"))
    page.select_option("#month", "2")
    set_range(page, "#hour", 9.5)
    page.reload()
    expect(page.locator("#cells .cell.on")).to_have_count(20)
    expect(page.locator("#month")).to_have_value("2")
    expect(page.locator("#clockTxt")).to_have_text("09:30")
    goto_section(page, "#chiffres")
    tap(page, page.locator("#resetBtn"))
    page.wait_for_load_state("load")
    expect(page.locator("#cells .cell.on")).to_have_count(12)
    expect(page.locator("#month")).to_have_value("5")


@scenario("Accessibilité : lien d'évitement, libellés, boutons nommés, langue")
def t_a11y(page):
    expect(page.locator("html")).to_have_attribute("lang", "fr")
    if not is_mobile(page):
        page.keyboard.press("Tab")
        expect(page.locator(".skip")).to_be_focused()
    for el in page.locator("input, select").all():
        i = el.get_attribute("id")
        assert page.locator(f"label[for='{i}']").count() or el.evaluate("e => !!e.closest('label')"), i
    for b in page.locator("button").all():
        assert (b.inner_text().strip() or b.get_attribute("aria-label")), b.evaluate("e => e.outerHTML")
    expect(page.locator(".cell").first).to_have_attribute("role", "button")
    expect(page.locator("#orient")).to_have_attribute("role", "radiogroup")


# ---------------------------------------------------------------- Lancement
def run():
    results, t0 = [], time.time()
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for fmt, kw in FORMATS.items():
            for title, fn in SCENARIOS:
                ctx = browser.new_context(**kw, locale="fr-FR")
                page = ctx.new_page()
                errors = []
                page.on("console", lambda m: m.type == "error" and errors.append(m.text))
                page.on("pageerror", lambda e: errors.append(str(e)))
                ok, msg = True, ""
                try:
                    page.goto(URL)
                    page.wait_for_load_state("load")
                    fn(page)
                    assert not errors, f"erreurs console : {errors}"
                    sw = page.evaluate("document.documentElement.scrollWidth")
                    assert sw <= page.viewport_size["width"], f"débordement horizontal : {sw}px"
                except Exception as e:  # noqa: BLE001
                    ok, msg = False, ((str(e).splitlines() or [repr(e)])[0])[:300]
                results.append((fmt, title, ok, msg))
                print(("OK   " if ok else "ÉCHEC"), fmt, "-", title, ("" if ok else " -> " + msg))
                ctx.close()
        browser.close()
    dur = time.time() - t0
    passed = sum(r[2] for r in results)
    lines = [
        "# Résultats des tests — Zénith", "",
        f"- Date : {datetime.now():%Y-%m-%d %H:%M}",
        "- Outil : Playwright (Chromium), fichier ouvert en local (`file://`)",
        "- Formats : desktop 1440×900 et mobile 390×844 (tactile activé)",
        "- Contrôles ajoutés à chaque test : aucune erreur console, aucun débordement horizontal",
        f"- **Résultat : {passed}/{len(results)} réussis** ({dur:.0f} s)", "",
        "| Format | Scénario | Résultat |", "|---|---|---|",
    ] + [f"| {f} | {t} | {'✅' if ok else '❌ ' + m} |" for f, t, ok, m in results]
    (ROOT / "tests" / "RESULTATS.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"\n{passed}/{len(results)} réussis en {dur:.0f} s")
    return passed == len(results)


if __name__ == "__main__":
    sys.exit(0 if run() else 1)
