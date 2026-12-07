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
      // Double-points tiles are placed at random, so each expected score follows the tile that opened.
      var first = 100;
      var hinted = 150;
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
        if (one('.clue-card .tag.double')) first = 200;
        button('Reveal answer').click();
        await wait('the answer', function () { return one('.answer'); });
        button('Right', '.mark-row').click();
        await wait('back to the board', function () { return !one('.game-overlay') && one('.game .board'); });
        var s = scores();
        expect('first team has the 100 tile (200 if double)', s[0].pts === String(first), JSON.stringify(s));
        return JSON.stringify(s);
      });
      await step('300 tile with a hint, picking team wrong: the tile ends, no steal', async function () {
        all('.game .board-col')[1].querySelectorAll('.tile')[2].click();
        await wait('the question card', function () { return one('.clue-card'); });
        if (one('.clue-card .tag.double')) hinted = 300;
        button('Hint').click();
        await wait('the hint', function () { return one('.hint-box'); });
        button('Reveal answer').click();
        await wait('the answer', function () { return one('.answer'); });
        expect('only the picking team can be marked', all('.mark-row button.right').length === 1);
        expect('no Nobody button (it would equal Wrong)', !button('Nobody got it'));
        button('Wrong', '.mark-row').click();
        await wait('back to the board', function () { return !one('.game-overlay'); });
        expect('no steal picker', !one('.steal-pick'));
        var s = scores();
        expect('scores unchanged', s[0].pts === String(first) && s[1].pts === '0' && s[2].pts === '0', JSON.stringify(s));
        return JSON.stringify(s);
      });
      await step('undo the wrong mark, then mark it right instead', async function () {
        button('Undo', '.game-bar').click();
        await wait('the question card again', function () { return one('.clue-card') && one('.mark-row button.right'); });
        button('Right', '.mark-row').click();
        await wait('back to the board', function () { return !one('.game-overlay'); });
        var s = scores();
        expect('Peacocks got the tile halved by the hint (150, or 300 if double)', s[1].pts === String(hinted), JSON.stringify(s));
        return JSON.stringify(s);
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
        expect('scores kept', s[0].pts === String(first) && s[1].pts === String(hinted), JSON.stringify(s));
        return JSON.stringify(s);
      });
    },
  };

  // Poses play up to one screen and stop there, for screenshots (tools/shots.mjs --pose <name>).
  // Ends the round through the game's own confirm dialog.
  async function endRound() {
    button('End round', '.game-bar').click();
    await wait('the confirm dialog', function () { return one('.dialog-card'); });
    button('End round', '.dialog-card').click();
    await wait('the dialog closed', function () { return !one('.dialog-card'); });
  }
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
  };
  scenarios['pose-final'] = async function () {
    await startIndiaMix();
    await openTile(0, 0);
    button('Reveal answer').click();
    await wait('the answer', function () { return one('.answer'); });
    button('Right', '.mark-row').click();
    await wait('the board', function () { return !one('.game-overlay'); });
    await endRound();
    await wait('round 2', function () { return one('.game .board') && one('.game-title').textContent.indexOf('2 of 2') !== -1; });
    await endRound();
    await wait('the final', function () { return one('.final .wagers'); });
  };
  scenarios['pose-results'] = async function () {
    await scenarios['pose-final']();
    var box = one('.final .wager input');
    box.value = '50';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    button('Show the question').click();
    await wait('the final question', function () { return one('.final .clue'); });
    button('Reveal answer').click();
    await wait('the final answer', function () { return one('.final .answer'); });
    all('.final .mark-row button.right').slice(0, 1).forEach(function (b) { b.click(); });
    await sleep(100);
    button('Finish the game').click();
    await wait('the results', function () { return one('.results .podium'); });
  };
  scenarios['podium-ties'] = async function () {
    await step('play to the end without anyone scoring', async function () {
        await startIndiaMix();
      await endRound();
      await wait('round 2', function () { return one('.game .board') && one('.game-title').textContent.indexOf('2 of 2') !== -1; });
      await endRound();
      await wait('the final', function () { return one('.final .wagers'); });
      expect('every team sits out', all('.final .wager.sitout').length === 3);
      button('Show the question').click();
      await wait('the final question', function () { return one('.final .clue'); });
      button('Reveal answer').click();
      await wait('the final answer', function () { return one('.final .answer'); });
      button('Finish the game').click();
      await wait('the results', function () { return one('.results .podium'); });
    });
    await step('a three-way tie stands level on the podium', async function () {
      var steps = all('.results .podium .step');
      expect('three steps', steps.length === 3, String(steps.length));
      expect('all on the top step', steps.every(function (el) { return el.classList.contains('step-1'); }), steps.map(function (el) { return el.className; }).join(' | '));
      var heights = steps.map(function (el) { return el.offsetHeight; });
      expect('same height', heights.every(function (x) { return x === heights[0]; }), heights.join(','));
      expect('tie title', one('.results-title').textContent.indexOf('tie') !== -1);
      return heights.join(',');
    });
  };
  scenarios['podium-winner'] = async function () {
    await step('a winner with two teams tied behind it stands in the middle, higher', async function () {
      await scenarios['pose-results']();
      var steps = all('.results .podium .step');
      expect('three steps', steps.length === 3);
      expect('winner in the middle', steps[1].classList.contains('step-1') && steps[1].textContent.indexOf('Tigers') !== -1, steps.map(function (el) { return el.className + ' ' + el.textContent; }).join(' | '));
      expect('the two behind level', steps[0].classList.contains('step-2') && steps[2].classList.contains('step-2') && steps[0].offsetHeight === steps[2].offsetHeight);
      expect('winner higher', steps[1].offsetHeight > steps[0].offsetHeight);
      return steps.map(function (el) { return el.offsetHeight; }).join(',');
    });
  };
  scenarios['dialogs'] = async function () {
    function roundNo() { return one('.game-title').textContent.indexOf('2 of 2') !== -1 ? 2 : 1; }
    await step('End round asks in a game dialog; Keep playing and Esc both cancel', async function () {
      await startIndiaMix();
      button('End round', '.game-bar').click();
      await wait('the dialog', function () { return one('.dialog-card'); });
      expect('titled', one('.dialog-card h2').textContent === 'End this round now?', one('.dialog-card h2').textContent);
      button('Keep playing', '.dialog-card').click();
      await wait('closed', function () { return !one('.dialog-card'); });
      expect('still round 1', roundNo() === 1);
      button('End round', '.game-bar').click();
      await wait('the dialog again', function () { return one('.dialog-card'); });
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await wait('closed by Esc', function () { return !one('.dialog-card'); });
      expect('still round 1 after Esc', roundNo() === 1);
    });
    await step('confirming ends the round', async function () {
      await endRound();
      await wait('round 2', function () { return roundNo() === 2; });
    });
    await step('Saved games: rename in a game dialog, Enter saves', async function () {
      await sleep(400);
      location.hash = '#/saves';
      await wait('a saved game', function () { return one('.save-card'); });
      button('Rename', '.save-card').click();
      await wait('the rename dialog', function () { return one('.dialog-card input'); });
      var input = one('.dialog-card input');
      expect('starts with the current name', input.value.indexOf('India Mix') === 0, input.value);
      input.value = 'Family night';
      one('.dialog-card').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await wait('renamed', function () { return one('.save-name') && one('.save-name').textContent === 'Family night'; });
    });
    await step('Delete asks first, with Cancel focused; confirming removes the game', async function () {
      button('Delete', '.save-card').click();
      await wait('the delete dialog', function () { return one('.dialog-card'); });
      expect('Cancel has focus', document.activeElement && document.activeElement.textContent === 'Cancel', document.activeElement && document.activeElement.textContent);
      button('Delete', '.dialog-card').click();
      await wait('no saved games', function () { return !one('.save-card'); });
    });
  };
  scenarios['pose-end-round'] = async function () {
    await startIndiaMix();
    button('End round', '.game-bar').click();
    await wait('the dialog', function () { return one('.dialog-card'); });
  };
  scenarios['pose-wager-error'] = async function () {
    await scenarios['pose-final']();
    var box = one('.final .wager input');
    box.value = '1500';
    box.dispatchEvent(new Event('input', { bubbles: true }));
  };
  scenarios['final-wager'] = async function () {
    await step('reach the final with Tigers on 100 and the others on 0', async function () {
      await scenarios['pose-final']();
      return JSON.stringify(scores());
    });
    var box;
    function type(value) {
      box.value = value;
      box.dispatchEvent(new Event('input', { bubbles: true }));
    }
    function askDisabled() { return button('Show the question') === undefined; }
    await step('teams on 0 sit out; Tigers bet from 1 to 100', async function () {
      var cards = all('.final .wager');
      expect('three cards', cards.length === 3, String(cards.length));
      expect('two sit out', all('.final .wager.sitout').length === 2);
      box = one('.final .wager input');
      expect('limit shown', box.getAttribute('placeholder') === '1 to 100', box.getAttribute('placeholder'));
      expect('question locked until a bet', askDisabled());
      expect('says why', one('.wager-missing').textContent.indexOf('needs a bet') !== -1);
    });
    await step('1500 and 0 are refused with a message', async function () {
      type('1500');
      expect('error for 1500', one('.wager-error').textContent.indexOf('from 1 to 100') !== -1, one('.wager-error').textContent);
      expect('locked at 1500', askDisabled());
      type('0');
      expect('error for 0', one('.wager-error').textContent.indexOf('from 1 to 100') !== -1);
      expect('locked at 0', askDisabled());
    });
    await step('a bet of 60 unlocks the question', async function () {
      type('60');
      expect('no error', one('.wager-error').textContent === '');
      expect('unlocked', !askDisabled());
      button('Show the question').click();
      await wait('the final question', function () { return one('.final .clue'); });
      button('Reveal answer').click();
      await wait('the final answer', function () { return one('.final .answer'); });
      expect('only Tigers can be marked', all('.final .mark-row button.right').length === 1);
      expect('two sit-out rows', all('.final .mark-row.sitout').length === 2);
    });
    await step('a wrong answer takes the bet away: 100 - 60 = 40', async function () {
      expect('Finish waits for every mark', !button('Finish the game') && one('.final').textContent.indexOf('Mark every team') !== -1);
      all('.final .mark-row button.wrong')[0].click();
      await sleep(100);
      button('Finish the game').click();
      await wait('the results', function () { return one('.results .podium'); });
      var text = one('.results').textContent;
      expect('Tigers on 40', /Tigers\s*40/.test(text.replace(/\s+/g, ' ')), text.slice(0, 200));
      return text.replace(/\s+/g, ' ').slice(0, 120);
    });
  };
  // Sections (Jay's request #26): the home page folds its groups; a custom game with 3 or more sections makes one
  // pooled column per section; picking only film topics makes one column per topic, 6 to a round.
  function groupCard(name) {
    return all('.group-card').filter(function (c) { return c.querySelector('.cat-text b').textContent === name; })[0];
  }
  scenarios['home-groups'] = async function () {
    await step('the home page shows one closed card per group', async function () {
      location.hash = '#/';
      await wait('the group cards', function () { return all('.group-card').length >= 8; });
      expect('every group starts closed', all('.group-card').every(function (c) { return c.getAttribute('aria-expanded') === 'false'; }) && !one('.home-tree'));
      return all('.group-card').length + ' groups';
    });
    await step('a click opens the Films tree with its section and topics, and a second click closes it', async function () {
      groupCard('Films').click();
      await wait('the Films tree', function () { return one('.home-tree .home-section-name'); });
      var title = one('.home-tree .home-section-name').textContent;
      var cards = all('.home-tree .cat-card').length;
      expect('the section is Indian Cinema', title === 'Indian Cinema', title);
      expect('its 13 film topics show', cards === 13, String(cards));
      expect('the card says it is open', groupCard('Films').getAttribute('aria-expanded') === 'true');
      groupCard('Films').click();
      await wait('the tree closed', function () { return !one('.home-tree'); });
      return title + ', ' + cards + ' topics';
    });
    await step('opening another group closes the first', async function () {
      groupCard('Films').click();
      await wait('the Films tree', function () { return one('.home-tree'); });
      groupCard('Sport').click();
      await wait('the Sport tree', function () { return one('.home-tree .home-section-name') && one('.home-tree .home-section-name').textContent === 'Indian Sport'; });
      expect('only one tree is open', all('.home-tree').length === 1);
      return 'Indian Sport';
    });
  };
  scenarios['pose-home-group'] = async function () {
    location.hash = '#/';
    await wait('the group cards', function () { return groupCard('Films'); });
    groupCard('Films').click();
    await wait('the Films tree', function () { return one('.home-tree'); });
    // For the screenshot only: without the hero, the cards and the open tree fit in one screen.
    one('.hero').style.display = 'none';
  };
  // Custom setup (Jay's feedback #21, #22 and #23): each round has 2 to 5 categories. A category is a section with the topics
  // picked inside it; the picker shows sections as tiles, and a tile opens its topics below it.
  function roundCard(i) { return all('.setup-round')[i]; }
  function roundChips(i) { return Array.prototype.slice.call(roundCard(i).querySelectorAll('.round-columns .col-chip')); }
  function chipNamed(i, name) {
    return roundChips(i).filter(function (c) { return c.querySelector('.col-chip-name .cat-chip-name').textContent === name; })[0];
  }
  function pickTile(i, name) {
    return Array.prototype.slice.call(roundCard(i).querySelectorAll('.pick-card')).filter(function (b) { return b.querySelector('.cat-text b').textContent === name; })[0];
  }
  function treeTopic(i, name) {
    return Array.prototype.slice.call(roundCard(i).querySelectorAll('.pick-tree .cat-toggle')).filter(function (b) { return b.querySelector('.cat-toggle-name').textContent === name; })[0];
  }
  function startBlocked() { return !button('Start game'); }
  scenarios['custom-sections'] = async function () {
    await step('each round starts with 4 categories; 2 are enough to start', async function () {
      location.hash = '#/setup';
      await wait('the setup', function () { return one('.setup-round .round-columns .col-chip'); });
      expect('round 1 has 4 categories', roundChips(0).length === 4, String(roundChips(0).length));
      chipNamed(0, 'Know India').querySelector('.col-chip-x').click();
      chipNamed(0, 'Indian Culture & Food').querySelector('.col-chip-x').click();
      expect('round 1 has 2 categories', roundChips(0).length === 2, String(roundChips(0).length));
      expect('Start is ready', !startBlocked());
    });
    await step("Indian Cinema keeps only 4 of its topics and still counts as 1 category", async function () {
      chipNamed(0, 'Indian Cinema').querySelector('button.col-chip-name').click();
      await wait('its topics below its tile', function () { return roundCard(0).querySelector('.pick-tree'); });
      expect('every film topic starts picked', Array.prototype.slice.call(roundCard(0).querySelectorAll('.pick-tree .cat-toggle')).every(function (b) { return b.classList.contains('on'); }));
      button('No topics', '.pick-tree').click();
      expect('with no topic, Indian Cinema leaves the round', roundChips(0).length === 1 && startBlocked());
      ['Bollywood Retro', 'Bollywood 90s & 2000s', 'Emoji Movies', 'Gujarati Cinema'].forEach(function (name) { treeTopic(0, name).click(); });
      var chip = chipNamed(0, 'Indian Cinema');
      expect('the chip says 4 of 13', chip && chip.querySelector('small').textContent === '4 of 13', chip ? chip.textContent : 'no chip');
      expect('still 2 categories', roundChips(0).length === 2);
      return chip.textContent;
    });
    await step('a click on Indian Sport folds Indian Cinema and opens its topics: Cricket, Tennis and Olympics only', async function () {
      pickTile(0, 'Indian Sport').click();
      expect('one open tree', roundCard(0).querySelectorAll('.pick-tree').length === 1 && roundCard(0).querySelector('.pick-tree').getAttribute('aria-label') === 'Indian Sport');
      button('No topics', '.pick-tree').click();
      ['Cricket', 'Tennis', 'Olympics & More'].forEach(function (name) { treeTopic(0, name).click(); });
      var part = chipNamed(0, 'Indian Sport').querySelector('small').textContent;
      expect('the chip says 3 of 11', part === '3 of 11', part);
      return part;
    });
    await step('new tiles come in with all of their topics, up to 5 categories', async function () {
      pickTile(0, 'Indian Music').click();
      pickTile(0, 'World').click();
      pickTile(0, 'People of India').click();
      expect('round 1 has 5 categories', roundChips(0).length === 5, String(roundChips(0).length));
      expect('a sixth tile is blocked', pickTile(0, 'Business & Brands').disabled);
      expect('the picker says the round is full', /the most a round can have/.test(roundCard(0).querySelector('.add-panel').textContent));
      button('Done', '.add-panel').click();
    });
    await step('the board has the 5 categories, and Indian Cinema only uses its 4 film topics', async function () {
      button('Start game').click();
      await wait('the board', function () { return one('.game .board .tile'); }, 15000);
      var heads = all('.game .col-head b').map(function (b) { return b.textContent; });
      expect('5 columns', heads.length === 5, heads.join(', '));
      expect('Indian Cinema and Indian Sport are columns', heads.indexOf('Indian Cinema') !== -1 && heads.indexOf('Indian Sport') !== -1, heads.join(', '));
      all('.game .board-col')[heads.indexOf('Indian Cinema')].querySelectorAll('.tile')[1].click();
      await wait('the question card', function () { return one('.clue-card'); });
      var topic = one('.clue-card .clue-cat').textContent;
      expect('the tile is from a picked film topic', /Bollywood Retro|Bollywood 90s|Emoji Movies|Gujarati Cinema/.test(topic), topic);
      return heads.join(', ') + '; the tile is from ' + topic;
    });
  };
  scenarios['custom-topics'] = async function () {
    await step('a round with 1 category cannot start, and Shuffle refills it', async function () {
      location.hash = '#/setup';
      await wait('the setup', function () { return one('.setup-round .round-columns .col-chip'); });
      while (roundChips(1).length > 1) roundChips(1)[0].querySelector('.col-chip-x').click();
      expect('Start waits', startBlocked() && /Round 2 needs at least 2 categories/.test(one('.start-bar').textContent));
      button('Shuffle', '.setup-round:nth-child(2)').click();
      expect('round 2 has 2 categories again', roundChips(1).length === 2, String(roundChips(1).length));
      expect('Start is ready', !startBlocked());
      return roundChips(1).map(function (c) { return c.textContent; }).join(', ');
    });
  };
  scenarios['pose-setup'] = async function () {
    location.hash = '#/setup';
    await wait('the setup', function () { return one('.setup-round'); });
  };
  scenarios['pose-setup-final'] = async function () {
    await scenarios['pose-setup']();
    // Screenshots capture the top of the page, so the round cards above the final are hidden rather than scrolled past.
    one('.setup-rounds').style.display = 'none';
    one('.setup-final select').focus();
  };
  // Screenshots capture the top of the page, so the poses below hide what sits above the picker.
  function pickerOnTop() {
    all('.page > h1, .page > .section:first-of-type, .section-head p').forEach(function (el) { el.style.display = 'none'; });
  }
  scenarios['pose-setup-add'] = async function () {
    await scenarios['pose-setup']();
    chipNamed(0, 'Indian Cinema').querySelector('button.col-chip-name').click();
    await wait('its topics', function () { return roundCard(0).querySelector('.pick-tree'); });
    pickerOnTop();
    roundCard(0).querySelector('.round-columns').style.display = 'none';
    all('.add-panel > p').forEach(function (el) { el.style.display = 'none'; });
  };
  scenarios['pose-setup-picker'] = async function () {
    await scenarios['pose-setup']();
    button('+ Add categories', '.setup-round').click();
    await wait('the picker', function () { return roundCard(0).querySelector('.pick-grid'); });
  };
  scenarios['pose-saves'] = async function () {
    await startIndiaMix();
    location.hash = '#/saves';
    await wait('a saved game', function () { return one('.save-card'); });
  };
  scenarios['pose-rules'] = async function () {
    await startIndiaMix();
    button('Rules', '.game-bar').click();
    await wait('the rules', function () { return one('.rules-list li'); });
  };
  scenarios['rules'] = async function () {
    await step('start India Mix and open Rules', async function () {
      await scenarios['pose-rules']();
      return all('.rules-list li').length + ' lines';
    });
    await step('the rules match the India Mix defaults', async function () {
      var text = all('.rules-list li').map(function (li) { return li.textContent; }).join(' | ');
      ['Right or Wrong', 'Round 1: tiles are worth 100 to 500 points.', 'Round 2: tiles are worth 200 to 1000 points.',
        'A wrong answer costs nothing.', 'No steals: only the team whose turn it is can answer.',
        'halves the tile', '30 seconds', 'Teams take turns', 'Final question', 'Undo'].forEach(function (want) {
        expect('rules mention "' + want + '"', text.indexOf(want) !== -1, text);
      });
    });
    await step('game keys are ignored while Rules is open', async function () {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', code: 'KeyP', bubbles: true }));
      await sleep(100);
      expect('not paused', !one('.pause-card'));
    });
    await step('Close shuts Rules', async function () {
      button('Close', '.rules-card').click();
      await wait('rules closed', function () { return !one('.rules-card') && !document.body.classList.contains('has-modal'); });
    });
  };
  scenarios['preview-link'] = async function () {
    await step('an old #/preview link opens the quick start', async function () {
      location.hash = '#/preview/bollywood-blast/1';
      await wait('the Bollywood Blast ready sheet', function () {
        var title = one('.ready-title h2');
        return title && location.hash === '#/new/bollywood-blast' && title.textContent;
      });
      return location.hash + ', ' + one('.ready-title h2').textContent;
    });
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
