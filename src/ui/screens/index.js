import { home } from './home.js';
import { newgame } from './newgame.js';
import { custom } from './custom.js';
import { play } from './play.js';
import { saves } from './saves.js';
import { settings } from './settings.js';
import { how } from './how.js';
import { go } from '../router.js';
import { h } from '../dom.js';

// Links to the old sample board (#/preview/<quick start>) open that quick start's setup sheet instead.
function preview(args) {
  return { node: h('div'), afterMount: () => go(args[0] ? `new/${args[0]}` : 'new') };
}

export const SCREENS = { home, new: newgame, setup: custom, play, saves, settings, how, preview };
