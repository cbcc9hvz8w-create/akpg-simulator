/**
 * Create a practice session from the selected deck's ordered, eligible card IDs.
 * The complete state is JSON-serializable and belongs to this practice mode.
 */
export function startPractice(deckId, cardIds) {
  const roundCards = [...new Set(cardIds)];
  return {
    deckId,
    total: roundCards.length,
    passed: 0,
    attempt: 0,
    round: 1,
    position: 0,
    roundCards,
    missedCards: [],
  };
}

export function currentQuestion(practice) {
  const cardId = practice.roundCards[practice.position];
  if (cardId === undefined) return null;
  return { cardId, attempt: practice.attempt };
}

export function reconcilePractice(practice, available) {
  const answered = practice.roundCards.slice(0, practice.position);
  const upcoming = practice.roundCards.slice(practice.position);
  const remaining = upcoming.filter(cardId => available.has(cardId));
  const missed = practice.missedCards.filter(cardId => available.has(cardId));
  const excluded = upcoming.length + practice.missedCards.length - remaining.length - missed.length;
  const lastGradeCard = (practice.lastAnswer?.previousRoundCards ?? answered).at(-1);
  const canUndo = practice.lastAnswer && available.has(lastGradeCard);
  if (!excluded && (!practice.lastAnswer || canUndo)) return practice;

  const nextRound = remaining.length === 0 && missed.length > 0;
  return {
    ...practice,
    total: practice.total - excluded,
    excluded: (practice.excluded ?? 0) + excluded,
    attempt: practice.attempt + 1,
    round: practice.round + Number(nextRound),
    position: nextRound ? 0 : answered.length,
    roundCards: nextRound ? missed : [...answered, ...remaining],
    missedCards: nextRound ? [] : missed,
    lastAnswer: !nextRound && canUndo ? practice.lastAnswer : undefined,
  };
}

/**
 * Return the next state. The caller supplies the attempt issued with the
 * question and persists the result before accepting another grade.
 */
export function submitAnswer(practice, attempt, correct) {
  const question = currentQuestion(practice);
  if (!question || question.attempt !== attempt) return practice;

  const missedCards = correct
    ? practice.missedCards
    : [...practice.missedCards, question.cardId];
  const next = {
    ...practice,
    passed: practice.passed + Number(correct),
    attempt: practice.attempt + 1,
    position: practice.position + 1,
    missedCards,
    lastAnswer: {correct},
  };

  if (next.position < next.roundCards.length) return next;
  if (missedCards.length === 0) return next;
  return {
    ...next,
    round: next.round + 1,
    position: 0,
    roundCards: missedCards,
    missedCards: [],
    lastAnswer: {correct, previousRoundCards: practice.roundCards},
  };
}

export function undoAnswer(practice) {
  const answer = practice.lastAnswer;
  if (!answer) return practice;

  const previousRound = answer.previousRoundCards;
  const roundCards = previousRound ?? practice.roundCards;
  const missedCards = previousRound ? practice.roundCards : practice.missedCards;
  return {
    ...practice,
    passed: practice.passed - Number(answer.correct),
    attempt: practice.attempt + 1,
    round: practice.round - Number(previousRound !== undefined),
    position: previousRound ? previousRound.length - 1 : practice.position - 1,
    roundCards,
    missedCards: answer.correct ? missedCards : missedCards.slice(0, -1),
    lastAnswer: undefined,
  };
}
