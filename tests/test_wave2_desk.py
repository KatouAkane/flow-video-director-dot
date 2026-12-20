"""Synthetic cuts only. Check actual compiled director workspace at both theme extremes."""
from pathlib import Path
import json
import tempfile
import unittest

from support import ROOT
from scripts import director_board, pack_renderer, quote_gate
from scripts.universe_core import plan_universe
from test_g17_universe import synthetic_universe
from test_g7_scene_draft_board import click
from test_g4_board_visual import CSSOM, fixture, js, wait_for


class DirectorDesk(unittest.TestCase):
    def test_three_views_nine_sizes_and_navigation(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        plan, source = fixture(root)
        episode = synthetic_universe()
        episode["cuts"][0]["cut_id"] = plan["shots"][0]["shot_id"]
        board = root / "index.html"
        board.write_text(director_board.board_page(plan, quote_gate.estimate_quote(plan), source,
                         root, universe=plan_universe(episode)), encoding="utf-8")
        with pack_renderer.browser_transport(board.as_uri()) as cdp:
            wait_for(cdp, "!!document.querySelector('#strip button')", "director desk")
            cdp.call("Emulation.setEmulatedMedia", {"features": [
                {"name": "prefers-reduced-motion", "value": "reduce"}]})
            for width, height in ((340,680),(460,840),(600,720),(680,720),(860,680),
                                  (960,640),(1280,800),(1440,900),(1680,960)):
                cdp.call("Emulation.setDeviceMetricsOverride", dict(width=width, height=height,
                         deviceScaleFactor=1, mobile=width < 600))
                for theme in ("dark","light"):
                    js(cdp, "window.__setTheme(" + json.dumps(theme) + ")")
                    for view in ("review","stage","compose"):
                        with self.subTest(width=width, theme=theme, view=view):
                            js(cdp, f"document.querySelector('button[data-view={view}]').click()")
                            rect = js(cdp, """(() => {
                              const q=s=>document.querySelector(s), bar=q('.bar'), main=q('main');
                              const r=q({review:'#hero .screen',stage:'#stage svg',compose:'#composition [data-role=planes]'}[document.body.dataset.view]).getBoundingClientRect();
                              return [bar.offsetHeight,bar.scrollWidth-bar.clientWidth,main.scrollWidth-main.clientWidth,
                                r.width,r.top,r.bottom,q('#hint').getBoundingClientRect().top];
                            })()""")
                            self.assertEqual(rect[:3], [44,0,0], rect)
                            self.assertGreater(rect[3], 0)
                            self.assertGreaterEqual(rect[4], 44)
                            self.assertLessEqual(rect[5], rect[6]+1, rect)
                            if view == "review" and (width < 1100 or height <= 640):
                                self.assertTrue(js(cdp, """[...document.querySelectorAll('#hero .inspector,#hero dl')]
                                  .every(n=>getComputedStyle(n).overflowY==='visible')"""))
                            if view == "review" and width < 600:
                                self.assertTrue(js(cdp, """(() => {
                                  const q=s=>document.querySelector(s), nav=q('.actions');
                                  const timer=q('#timer'), env=q('#env');
                                  timer.hidden=false;
                                  const disconnected=getComputedStyle(timer).display==='none';
                                  env.classList.add('connected');
                                  const connected=getComputedStyle(timer).display!=='none';
                                  env.classList.remove('connected');
                                  timer.hidden=true;
                                  return disconnected && connected && q('.bar #fold').offsetWidth>0 && nav.scrollWidth<=nav.clientWidth &&
                                    new Set([...nav.children].map(n=>n.offsetTop)).size===1 &&
                                    q('#hero .screen').getBoundingClientRect().top<=innerHeight*.30 &&
                                    q('#hero .bezel').offsetHeight<=innerHeight*.30 &&
                                    getComputedStyle(q('.danger:disabled')).borderStyle==='dashed';
                                })()"""))
                            report = js(cdp, "(" + CSSOM + ")(['#views button','.actions button','#stats','#hint','#filters button'])")
                            self.assertEqual(report["missing"], 0)
                            self.assertGreaterEqual(report["min"], 4.5)
            self.assertTrue(js(cdp, """(() => {
              const q=s=>document.querySelector(s);
              q('button[data-view=review]').click();
              q('#more').click(); q('#sample').click();
              if(!q('#pair').textContent.includes('041 → 042')) return false;
              q('#choices button').click();
              if(!q('#side').textContent.includes('同侧')) return false;
              q('button[data-view=review]').click(); q('#primary').click();
              q('#filters button:nth-child(2)').click();
              if(q('#ordinal').value!=='2'||q('#strip').childElementCount!==1) return false;
              q('#filters button').click();
              q('#band').dispatchEvent(new KeyboardEvent('keydown',{key:'End'}));
              const panel=q('#flow-universe');
              if(panel.open||q('#ordinal').value!=='280'||q('#strip').childElementCount!==7) return false;
              panel.open=true;
              const fits=panel.scrollHeight>panel.clientHeight && panel.querySelectorAll('li').length===280;
              q('[data-jump="2"]').click();
              if (!fits || q('#hero article')?.id!=='shot-2') return false;
              q('#scope').click();
              return q('#band').childElementCount===280;
            })()"""))

    def test_archive_is_not_verification_and_strip_selects_real_card(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        plan, source = fixture(root)
        board = root / "studio.html"
        board.write_text(director_board.board_page(plan, quote_gate.estimate_quote(plan), source, root),
                         encoding="utf-8")
        with pack_renderer.browser_transport(board.as_uri()) as cdp:
            wait_for(cdp, "!!document.querySelector('#hero article')", "first shot")
            cdp.call("Page.bringToFront")
            click(cdp, "button[data-view=compose]")
            click(cdp, "#primary")
            wait_for(cdp, "+document.querySelector('[data-role=frame-readout]').dataset.frame>0", "play")
            click(cdp, "#primary")
            self.assertEqual(js(cdp, "document.querySelector('#primary').textContent"), "播放")
            click(cdp, "button[data-view=review]")
            self.assertTrue(js(cdp, """(() => {
                const q=s=>document.querySelector(s);
                q('[data-done-check]').click();
                if (!q('#stats').textContent.includes('已核验 0')) return false;
                q('#strip button:nth-child(2)').click();
                return q('#hero article').id==='shot-2' && q('#ordinal').value==='2';
            })()"""))
