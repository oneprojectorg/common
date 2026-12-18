import { getDecisionCommonProperties } from '@op/analytics/client-utils';
import posthog from 'posthog-js';

export const trackFormQuestionsCopied = ({
  processInstanceId,
  sourceProcessInstanceId,
  questionCount,
}: {
  processInstanceId: string;
  sourceProcessInstanceId: string;
  questionCount: number;
}) =>
  posthog.capture(
    'proposal_form_questions_copied',
    getDecisionCommonProperties({
      decisionInstanceId: processInstanceId,
      additionalProps: {
        source_process_id: sourceProcessInstanceId,
        question_count: questionCount,
      },
    }),
  );
