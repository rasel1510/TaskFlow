'use client';

import AIPlan, { type PlanStep } from '@/components/kokonutui/ai-plan';
import AIReasoning, { type ReasoningStep } from '@/components/kokonutui/ai-reasoning';
import type { CopilotStep } from '@/lib/copilot-activity';

const outcomes = {
  running: 'In progress.',
  success: 'Completed.',
  error: 'Couldn’t complete this step.',
} as const;

export default function FlowAiActivity({ steps, busy = false }: { steps: CopilotStep[]; busy?: boolean }) {
  const plan = steps.map<PlanStep>(step => ({
    id: String(step.id),
    title: step.label,
    status: step.status === 'success' ? 'done' : step.status,
    detail: step.status === 'running' ? step.detail : undefined,
  }));
  const reasoning = steps.flatMap<ReasoningStep>(step => step.status === 'pending' ? [] : [{
    id: String(step.id),
    kind: step.kind ?? 'action',
    text: step.label,
    active: step.status === 'running',
    outcome: step.detail ?? outcomes[step.status],
  }]);

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <AIPlan steps={plan} className="max-w-none" />
      {reasoning.length > 0 && <AIReasoning title="AI Reasoning" steps={reasoning} streaming={busy} className="max-w-none" />}
    </div>
  );
}
