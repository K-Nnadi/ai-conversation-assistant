export interface HistoryTurnQuestion {
  questionId: string;
  text: string;
}

export interface HistoryTurnAnswer {
  answerId: string;
  questionId: string | null;
  text: string;
}

export interface HistoryTurn<
  Q extends HistoryTurnQuestion = HistoryTurnQuestion,
  A extends HistoryTurnAnswer = HistoryTurnAnswer,
> {
  question: Q | null;
  answers: A[];
}

export function pairHistoryTurns<
  Q extends HistoryTurnQuestion,
  A extends HistoryTurnAnswer,
>(questions: readonly Q[], answers: readonly A[]): HistoryTurn<Q, A>[] {
  const unused = [...answers];
  const turns: HistoryTurn<Q, A>[] = questions.map((question) => {
    const matched = unused.filter(
      (answer) => answer.questionId && answer.questionId === question.questionId,
    );
    for (const answer of matched) {
      unused.splice(unused.indexOf(answer), 1);
    }
    return { question, answers: matched };
  });

  for (const turn of turns) {
    if (turn.answers.length === 0 && unused.length > 0) {
      const next = unused.shift();
      if (next) {
        turn.answers.push(next);
      }
    }
  }

  for (const answer of unused) {
    turns.push({ question: null, answers: [answer] });
  }

  return turns;
}
