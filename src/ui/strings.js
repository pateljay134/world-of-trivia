// All interface text, so the game can be translated later. t(key, vars) fills {name} slots.

const EN = {
  'app.name': 'World of Trivia',
  'app.tagline': 'Trivia for family and friends. Anywhere, anytime.',

  'nav.home': 'Home',
  'nav.how': 'How to play',
  'nav.settings': 'Settings',
  'nav.back': 'Back',

  'loading': 'Loading the game',
  'error.title': 'The game could not load',
  'error.body': 'Check your connection, then reload the page.',
  'error.retry': 'Reload',

  'timer.label': 'Time left',
  'timer.pause': 'Pause',
  'timer.resume': 'Resume',
  'timer.warn': '10 seconds left',
  'timer.done': 'Time is up',

  'preview.label': 'Preview',
  'preview.banner': 'World of Trivia is being built in the open. Boards, teams and themes work now, and verified questions are on their way.',

  'home.new': 'New game',
  'home.how': 'How to play',
  'home.settings': 'Settings',
  'home.topics': 'Topics',
  'home.topicsHelp': 'India first, more countries later. Topics marked "coming soon" are waiting for verified questions.',

  'new.title': 'New game',
  'new.region': 'Players from',
  'new.soon': 'soon',
  'new.quick': 'Quick start',
  'new.quickHelp': 'Pick one to see its rounds and name your teams.',
  'new.custom': 'Custom game',
  'new.customBlurb': 'Choose every round, topic, team and rule yourself.',

  'quick.round.one': '1 round',
  'quick.round.other': '{n} rounds',
  'quick.topics': '{n} topics',
  'quick.final': 'final question',
  'quick.minutes': 'about {n} min',

  'ready.look': 'Look',
  'ready.change': 'Change',
  'ready.rounds': 'Rounds',
  'ready.round': 'Round {n}',
  'ready.roundSize': '{cats} topics, {rows} questions each, {low} to {high} points',
  'ready.final': 'Then a final question with wagers.',
  'ready.noFinal': 'No final round.',
  'ready.teams': 'Teams',
  'ready.teamName': 'Team {n} name',
  'ready.addTeam': 'Add a team',
  'ready.removeTeam': 'Remove {name}',
  'ready.start': 'Start game',
  'ready.seeBoard': 'See the board',
  'ready.previewNote': 'Questions are still being verified, so the board opens with sample cards.',
  'ready.close': 'Close',

  'setup.title': 'Custom game',
  'setup.soon': 'The full custom setup (rounds, board sizes, rules) is being built. For now, start from a quick start; you can rename teams there.',
  'setup.topics': 'All topics',

  'board.round': 'Round {n} of {total}',
  'board.points': '{n} points',
  'board.sample': 'Sample card',
  'board.sampleText': 'This is a sample card. Verified questions for {cat} are being checked and will appear here.',
  'board.reveal': 'Reveal answer',
  'board.sampleAnswer': 'Sample answer',
  'board.back': 'Back to the board',
  'board.next': 'Next round',
  'board.prev': 'Previous round',
  'board.note': 'Preview: every tile opens a sample card until verified questions arrive.',
  'board.score': '{n}',

  'settings.title': 'Settings',
  'settings.theme': 'Theme',
  'settings.themeHelp': 'A theme changes the background, buttons, board and dialogs together. Your choice is saved on this device.',
  'settings.current': 'In use',
  'settings.about': 'About',
  'settings.version': 'Version {v}',
  'settings.questions.zero': 'Verified questions are on their way.',
  'settings.questions.some': '{n} verified questions in {c} topics.',
  'settings.source': 'Code and questions on GitHub',
  'settings.report': 'Report a problem',

  'how.title': 'How to play',
  'how.1': 'Pick a quick start, or build your own game with rounds, topics and teams.',
  'how.2': 'Put the game on a TV or laptop everyone can see. One person hosts and reads the questions.',
  'how.3': 'Teams take turns choosing a tile. Bigger numbers mean harder questions.',
  'how.4': 'The team answers out loud. If they miss, the other teams can try to steal.',
  'how.5': 'Reveal the answer and mark who got it right. Taking a hint halves the points.',
  'how.6': 'Pause any time. The game saves on this device, so you can carry on later.',

  'cat.soon': 'Coming soon',
  'cat.count': '{n} questions',

  'footer.report': 'Report a problem',
  'footer.source': 'GitHub',
};

export const TEAM_NAMES = ['Tigers', 'Peacocks', 'Comets', 'Lotus', 'Rockets', 'Monsoon', 'Mangoes', 'Owls'];

export function t(key, vars) {
  const text = Object.prototype.hasOwnProperty.call(EN, key) ? EN[key] : key;
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (m, name) => (vars[name] === undefined ? m : String(vars[name])));
}

export function plural(base, n, vars) {
  return t(n === 1 ? base + '.one' : base + '.other', { n, ...vars });
}
