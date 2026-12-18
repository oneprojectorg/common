import { StatusDot, type StatusDotIntent } from '@op/sense/StatusDot';

type ProjectStatusKind = 'notStarted' | 'active' | 'done' | 'dropped';

const INTENT_BY_KIND: Record<ProjectStatusKind, StatusDotIntent> = {
  notStarted: 'neutral',
  active: 'warning',
  done: 'success',
  dropped: 'danger',
};

/** The phase a project is in. Static until projects have a status. */
export const ProjectStatus = ({
  label,
  kind,
}: {
  label: string;
  kind: ProjectStatusKind;
}) => (
  <StatusDot intent={INTENT_BY_KIND[kind]}>
    <span className="text-sm text-foreground">{label}</span>
  </StatusDot>
);
