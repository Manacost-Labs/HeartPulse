/** One line of the timeline: who did what, cards only by their known names. */
export type ReplayStep = { side: 'you' | 'opponent' | 'game'; text: string };
export type ReplayTurn = { turn: number; side?: 'friendly' | 'opposing'; title: string; steps: ReplayStep[] };

export function constructedTurns(lines: string[], name: (id: string | undefined) => string): ReplayTurn[] {
  const cards = new Map<string, { card: string; side: string }>();
  const turns: ReplayTurn[] = [];
  let current: ReplayTurn = { turn: 0, title: 'Начало игры', steps: [] };
  const who = (side: string | undefined): ReplayStep['side'] => (side === 'L' ? 'you' : side === 'O' ? 'opponent' : 'game');
  const card = (n: string) => cards.get(n);
  for (const line of lines) {
    const [record, ...args] = line.split(' ');
    if (record === 'E' && args[4] !== '-') cards.set(args[0], { card: args[4], side: args[1] });
    else if (record === 'T') {
      if (current.steps.length) turns.push(current);
      const turn = Math.ceil(Number(args[0]) / 2);
      current = { turn, side: args[1] === 'L' ? 'friendly' : 'opposing', title: `Ход ${turn} · ${args[1] === 'L' ? 'вы' : 'соперник'}`, steps: [] };
    } else if (record === 'P') {
      const played = card(args[0]);
      const target = args[1] !== '-' ? card(args[1]) : undefined;
      if (played) current.steps.push({ side: who(played.side), text: `разыгрывает «${name(played.card)}»${target ? ` → «${name(target.card)}»` : ''}` });
    } else if (record === 'A') {
      const attacker = card(args[0]);
      const target = card(args[1]);
      if (attacker) current.steps.push({ side: who(attacker.side), text: `«${name(attacker.card)}» атакует${target ? ` «${name(target.card)}»` : ''}` });
    } else if (record === 'U') {
      const used = card(args[0]);
      if (used) current.steps.push({ side: who(used.side), text: `использует «${name(used.card)}»` });
    } else if (record === 'c') {
      current.steps.push({ side: 'you', text: `выбирает «${name(args[0])}»` });
    } else if (record === 'R') {
      current.steps.push({ side: 'game', text: args[0] === 'WON' ? 'Победа' : args[0] === 'LOST' ? 'Поражение' : 'Игра окончена' });
    }
  }
  if (current.steps.length) turns.push(current);
  return turns;
}

export function battlegroundsTurns(lines: string[], name: (id: string | undefined) => string): ReplayTurn[] {
  const cards = new Map<string, string>();
  let received: { id: string; step: ReplayStep } | undefined;
  const turns: ReplayTurn[] = [];
  let current: ReplayTurn = { turn: 0, title: 'Выбор героя', steps: [] };
  const actions: Record<string, string> = { BUY: 'покупает', SELL: 'продаёт', PLAY: 'разыгрывает', POWER: 'сила героя:', USE: 'активирует' };
  for (const line of lines) {
    const [record, ...args] = line.split(' ');
    if (record === 'E' && args[4] !== '-') {
      cards.set(args[0], args[4]);
      // RECEIVE precedes the first visible face of the card. Only use the immediate arrival in our own hand.
      if (received && args[0] === received.id && args[1] === 'L' && args[2] === 'HAND') {
        received.step.text = `получает от напарника «${name(args[4])}»`;
        received = undefined;
      }
    }
    if (record === 'M' || record === 'F' || record === 'T' || record === 'R') received = undefined;
    if (record === 'T') {
      if (current.steps.length) turns.push(current);
      current = { turn: Number(args[0]), title: `Ход ${args[0]} · таверна`, steps: [] };
    } else if (record === 'M' && args[0] === 'PASS') {
      const card = cards.get(args[1]);
      current.steps.push({ side: 'you', text: card ? `передаёт напарнику «${name(card)}»` : 'передаёт карту напарнику' });
    } else if (record === 'M' && args[0] === 'RECEIVE') {
      const step: ReplayStep = { side: 'you', text: 'получает карту от напарника' };
      if (args[1] !== '-') received = { id: args[1], step };
      current.steps.push(step);
    } else if (record === 'M' && actions[args[0]]) {
      const card = cards.get(args[1]);
      if (card) current.steps.push({ side: 'you', text: `${actions[args[0]]} «${name(card)}»` });
    } else if (record === 'M' && (args[0] === 'REFRESH' || args[0] === 'UPGRADE')) {
      current.steps.push({ side: 'you', text: args[0] === 'REFRESH' ? 'обновляет таверну' : 'повышает уровень таверны' });
    } else if (record === 'c') {
      current.steps.push({ side: 'you', text: `выбирает «${name(args[0])}»` });
    } else if (record === 'f') {
      const result = args[0] === 'WIN' ? 'победа' : args[0] === 'LOSS' ? 'поражение' : 'ничья';
      current.steps.push({ side: 'game', text: `Бой: ${result}${args[1] !== '0' ? `, урон по вам ${args[1]}` : ''}${args[2] !== '0' ? `, урон по сопернику ${args[2]}` : ''}` });
    } else if (record === 'R') {
      current.steps.push({ side: 'game', text: `Игра окончена: ${args[0]}-е место` });
    }
  }
  if (current.steps.length) turns.push(current);
  return turns;
}
