import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useProductDetailCommunityActions } from './useProductDetailCommunityActions';
import { questionApi } from '../api';
import { hasStoredValue } from '../utils/safeStorage';
import type { PendingProductQuestion } from '../pages/productDetailHelpers';

jest.mock('../api', () => ({
  questionApi: {
    ask: jest.fn(),
  },
  reviewApi: {
    create: jest.fn(),
  },
}));

jest.mock('../utils/safeStorage', () => ({
  ...jest.requireActual('../utils/safeStorage'),
  hasStoredValue: jest.fn(() => true),
}));

jest.mock('../utils/accessibleMessage', () => ({
  announceAccessibleMessage: jest.fn(),
}));

const createDeferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((promiseResolve) => {
    resolve = promiseResolve;
  });
  return { promise, resolve };
};

const Harness: React.FC<{
  id: string;
  questionText: string;
  fetchQuestions: jest.Mock;
}> = ({ id, questionText, fetchQuestions }) => {
  const nonCriticalRequestSeqRef = React.useRef(1);
  const [, setPendingQuestions] = React.useState<PendingProductQuestion[]>([]);
  const [, setQuestionSubmitting] = React.useState(false);
  const [, setQuestionText] = React.useState(questionText);

  const { handleAskQuestion } = useProductDetailCommunityActions({
    fetchQuestions,
    fetchReviewableOrders: jest.fn(),
    fetchReviews: jest.fn(),
    id,
    isCurrentNonCriticalRequest: (seq) => seq === nonCriticalRequestSeqRef.current,
    language: 'en',
    navigate: jest.fn(),
    nonCriticalRequestSeqRef,
    questionText,
    setPendingQuestions,
    setQuestionSubmitting,
    setQuestionText,
    t: (key) => key,
  });

  return (
    <button type="button" onClick={() => void handleAskQuestion()}>
      Ask
    </button>
  );
};

describe('useProductDetailCommunityActions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (hasStoredValue as jest.Mock).mockReturnValue(true);
  });

  it('prevents concurrent duplicate Q&A submissions with a synchronous in-flight lock', async () => {
    const askRequest = createDeferred<{ data: unknown }>();
    const fetchQuestions = jest.fn().mockResolvedValue(undefined);
    (questionApi.ask as jest.Mock).mockReturnValue(askRequest.promise);

    render(<Harness id="42" questionText="Is this waterproof?" fetchQuestions={fetchQuestions} />);

    const askButton = screen.getByRole('button', { name: 'Ask' });
    fireEvent.click(askButton);
    fireEvent.click(askButton);

    expect(questionApi.ask).toHaveBeenCalledTimes(1);
    expect(questionApi.ask).toHaveBeenCalledWith(42, 'Is this waterproof?');

    await act(async () => {
      askRequest.resolve({ data: {} });
      await askRequest.promise;
    });

    await waitFor(() => expect(fetchQuestions).toHaveBeenCalledTimes(1));

    // Lock is released once the first submission settles.
    (questionApi.ask as jest.Mock).mockResolvedValueOnce({ data: {} });
    fireEvent.click(askButton);
    await waitFor(() => expect(questionApi.ask).toHaveBeenCalledTimes(2));
  });

  it('releases the in-flight Q&A lock when navigating to a different product', () => {
    const firstAskRequest = createDeferred<{ data: unknown }>();
    const fetchQuestions = jest.fn().mockResolvedValue(undefined);
    (questionApi.ask as jest.Mock).mockReturnValueOnce(firstAskRequest.promise);

    const { rerender } = render(
      <Harness id="42" questionText="Question on product 42?" fetchQuestions={fetchQuestions} />,
    );

    const askButton = screen.getByRole('button', { name: 'Ask' });
    fireEvent.click(askButton);
    expect(questionApi.ask).toHaveBeenCalledTimes(1);

    (questionApi.ask as jest.Mock).mockResolvedValueOnce({ data: {} });
    rerender(
      <Harness id="99" questionText="Question on product 99?" fetchQuestions={fetchQuestions} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));

    expect(questionApi.ask).toHaveBeenCalledTimes(2);
    expect(questionApi.ask).toHaveBeenLastCalledWith(99, 'Question on product 99?');
  });
});
