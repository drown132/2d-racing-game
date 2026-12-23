// Frozen 11-value GameState enum and transition table
// (contracts/module-contracts.md §3; contracts/ui-contract.md §1).

export const GameState = Object.freeze({
  LOADING: 'LOADING',
  MAIN_MENU: 'MAIN_MENU',
  MODE_SELECTION: 'MODE_SELECTION',
  TRACK_SELECTION: 'TRACK_SELECTION',
  CAR_SELECTION: 'CAR_SELECTION',
  GARAGE: 'GARAGE',
  COUNTDOWN: 'COUNTDOWN',
  RACING: 'RACING',
  PAUSED: 'PAUSED',
  RESULTS: 'RESULTS',
  CHAMPIONSHIP_RESULTS: 'CHAMPIONSHIP_RESULTS',
});

export const GAME_STATES = Object.freeze(Object.values(GameState));
export const GAME_STATE_SET = new Set(GAME_STATES);

export const ALLOWED_TRANSITIONS = Object.freeze({
  [GameState.LOADING]: Object.freeze([GameState.MAIN_MENU]),
  [GameState.MAIN_MENU]: Object.freeze([
    GameState.MODE_SELECTION,
    GameState.TRACK_SELECTION,
    GameState.CAR_SELECTION,
    GameState.GARAGE,
  ]),
  [GameState.MODE_SELECTION]: Object.freeze([
    GameState.MAIN_MENU,
    GameState.TRACK_SELECTION,
    GameState.COUNTDOWN,
  ]),
  [GameState.TRACK_SELECTION]: Object.freeze([
    GameState.MODE_SELECTION,
    GameState.MAIN_MENU,
    GameState.COUNTDOWN,
  ]),
  [GameState.CAR_SELECTION]: Object.freeze([GameState.MAIN_MENU]),
  [GameState.GARAGE]: Object.freeze([GameState.MAIN_MENU]),
  [GameState.COUNTDOWN]: Object.freeze([GameState.RACING, GameState.PAUSED]),
  [GameState.RACING]: Object.freeze([GameState.PAUSED, GameState.RESULTS]),
  [GameState.PAUSED]: Object.freeze([
    GameState.COUNTDOWN,
    GameState.RACING,
    GameState.MAIN_MENU,
  ]),
  [GameState.RESULTS]: Object.freeze([
    GameState.COUNTDOWN,
    GameState.CHAMPIONSHIP_RESULTS,
    GameState.MAIN_MENU,
  ]),
  [GameState.CHAMPIONSHIP_RESULTS]: Object.freeze([GameState.COUNTDOWN, GameState.MAIN_MENU]),
});

export function canTransition(from, to) {
  if (!GAME_STATE_SET.has(from) || !GAME_STATE_SET.has(to)) return false;
  const allowed = ALLOWED_TRANSITIONS[from];
  return Array.isArray(allowed) && allowed.includes(to);
}
