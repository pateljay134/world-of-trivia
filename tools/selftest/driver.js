// Dev-only test driver. The preview server injects this script when the page is opened with ?selftest=<scenario>;
// it plays the game through the page's own buttons, then posts a report to /__selftest. Never part of the built page.
(function () {
  var name = new URLSearchParams(location.search).get('selftest');
  var log = [];

  function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function wait(label, test, ms) {
    var limit = Date.now() + (ms || 8000);
    return new Promise(function (resolve, reject) {
      (function poll() {
        var value;
        try { value = test(); } catch (err) { value = null; }
        if (value) return resolve(value);
        if (Date.now() > limit) return reject(new Error('timed out waiting for ' + label));
        setTimeout(poll, 40);
      })();
    });
  }

  function all(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  function one(sel) { return document.querySelector(sel); }
  function button(text, scope) {
    return all((scope || '') + ' button, ' + (scope || '') + ' a.btn').filter(function (el) {
      return el.textContent.trim().indexOf(text) === 0 && !el.disabled;
    })[0];
  }
  function scores() {
    return all('.game .score').map(function (el) {
      return { name: el.querySelector('.score-name').firstChild.textContent, pts: el.querySelector('.score-pts').textContent };
    });
  }
  function expect(label, ok, detail) {
    if (!ok) throw new Error(label + (detail ? ': ' + detail : ''));
  }

  async function step(label, fn) {
    try {
      var detail = await fn();
      log.push({ step: label, ok: true, detail: detail || '' });
    } catch (err) {
      log.push({ step: label, ok: false, detail: String(err && err.message || err) });
      throw err;
    }
  }

  var scenarios = {
    'play-basic': async function () {
      await step('open the India Mix quick start', async function () {
        location.hash = '#/new/india-mix';
        await wait('the ready sheet', function () { return one('.ready'); });
      });
      await step('start the game', async function () {
        button('Start game', '.ready').click();
        await wait('the board', function () { return one('.game .board .tile'); }, 15000);
        return JSON.stringify(scores());
      });
      await step('open a 100 tile, reveal, mark the picking team right', async function () {
        all('.game .board-col')[0].querySelector('.tile').click();
        await wait('the question card', function () { return one('.clue-card'); });
        button('Reveal answer').click();
        await wait('the answer', function () { return one('.answer'); });
        button('Right', '.mark-row').click();
        await wait('back to the board', function () { return !one('.game-overlay') && one('.game .board'); });
        var s = scores();
        expect('first team has 100', s[0].pts === '100', JSON.stringify(s));
        return JSON.stringify(s);
      });
      await step('300 tile with a hint, picking team wrong, third team steals', async function () {
        all('.game .board-col')[1].querySelectorAll('.tile')[2].click();
        await wait('the question card', function () { return one('.clue-card'); });
        button('Hint').click();
        await wait('the hint', function () { return one('.hint-box'); });
        button('Reveal answer').click();
        await wait('the answer', function () { return one('.answer'); });
        button('Wrong', '.mark-row').click();
        await wait('steal rows', function () { return one('.mark-help'); });
        var rows = all('.mark-row').filter(function (r) { return r.querySelector('.mark-name') && r.querySelector('.mark-name').textContent.indexOf(scores()[2].name) === 0; });
        expect('a steal row for the third team', rows.length === 1);
        rows[0].querySelector('button.right').click();
        await wait('back to the board', function () { return !one('.game-overlay'); });
        var s = scores();
        expect('third team scored a steal', Number(s[2].pts) > 0 && s[1].pts === '0', JSON.stringify(s));
        return JSON.stringify(s);
      });
      await step('undo the steal', async function () {
        button('Undo', '.game-bar').click();
        await wait('the question card again', function () { return one('.clue-card'); });
        var s = scores();
        expect('steal removed', s[2].pts === '0', JSON.stringify(s));
        button('Nobody got it').click();
        await wait('back to the board', function () { return !one('.game-overlay'); });
        return JSON.stringify(scores());
      });
      await step('pause and resume', async function () {
        button('Pause', '.game-bar').click();
        await wait('the pause cover', function () { return one('.pause-overlay'); });
        button('Resume', '.pause-overlay').click();
        await wait('the cover gone', function () { return !one('.pause-overlay'); });
      });
      await step('the game is in Saved games and continues with its scores', async function () {
        await sleep(400);
        location.hash = '#/saves';
        await wait('a saved game', function () { return one('.save-card'); });
        expect('one saved game', all('.save-card').length === 1);
        expect('marked in progress', one('.save-card').textContent.indexOf('In progress') !== -1);
        button('Continue', '.save-card').click();
        await wait('the board', function () { return one('.game .board'); });
        var s = scores();
        expect('scores kept', s[0].pts === '100', JSON.stringify(s));
        return JSON.stringify(s);
      });
    },
  };

  // Poses play up to one screen and stop there, for screenshots (tools/shots.mjs --pose <name>).
  async function startIndiaMix() {
    location.hash = '#/new/india-mix';
    await wait('the ready sheet', function () { return one('.ready'); });
    button('Start game', '.ready').click();
    await wait('the board', function () { return one('.game .board .tile'); }, 15000);
  }
  async function openTile(col, row) {
    all('.game .board-col')[col].querySelectorAll('.tile')[row].click();
    await wait('the question card', function () { return one('.clue-card'); });
  }
  scenarios['pose-board'] = async function () {
    await startIndiaMix();
    await openTile(0, 0);
    button('Reveal answer').click();
    await wait('the answer', function () { return one('.answer'); });
    button('Right', '.mark-row').click();
    await wait('the board', function () { return !one('.game-overlay'); });
  };
  scenarios['pose-question'] = async function () {
    await startIndiaMix();
    await openTile(2, 2);
  };
  scenarios['pose-answer'] = async function () {
    await startIndiaMix();
    await openTile(1, 3);
    button('Hint').click();
    await wait('the hint', function () { return one('.hint-box'); });
    button('Reveal answer').click();
    await wait('the answer', function () { return one('.answer'); });
    button('Wrong', '.mark-row').click();
    await wait('steal rows', function () { return one('.mark-help'); });
  };
  scenarios['pose-final'] = async function () {
    window.confirm = function () { return true; };
    await startIndiaMix();
    await openTile(0, 0);
    button('Reveal answer').click();
    await wait('the answer', function () { return one('.answer'); });
    button('Right', '.mark-row').click();
    await wait('the board', function () { return !one('.game-overlay'); });
    button('End round', '.game-bar').click();
    await wait('round 2', function () { return one('.game .board') && one('.game-title').textContent.indexOf('2 of 2') !== -1; });
    button('End round', '.game-bar').click();
    await wait('the final', function () { return one('.final .wagers'); });
  };
  scenarios['pose-results'] = async function () {
    await scenarios['pose-final']();
    button('Show the question').click();
    await wait('the final question', function () { return one('.final .clue'); });
    button('Reveal answer').click();
    await wait('the final answer', function () { return one('.final .answer'); });
    all('.final .mark-row').forEach(function (row, i) { row.querySelector(i === 0 ? 'button.right' : 'button.wrong').click(); });
    await sleep(100);
    button('Finish the game').click();
    await wait('the results', function () { return one('.results .podium'); });
  };
  scenarios['pose-setup'] = async function () {
    location.hash = '#/setup';
    await wait('the setup', function () { return one('.setup-round'); });
  };
  scenarios['pose-saves'] = async function () {
    await startIndiaMix();
    location.hash = '#/saves';
    await wait('a saved game', function () { return one('.save-card'); });
  };

  async function run() {
    var ok = true;
    try {
      if (!scenarios[name]) throw new Error('no scenario named ' + name);
      await wait('the app', function () { return document.getElementById('app').getAttribute('data-ready') === '1'; }, 15000);
      await scenarios[name]();
    } catch (err) {
      ok = false;
    }
    document.title = (ok ? 'PASS ' : 'FAIL ') + name;
    fetch('/__selftest', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-wot-dev': '1' },
      body: JSON.stringify({ name: name, ok: ok, log: log }),
    });
  }

  run();
})();
