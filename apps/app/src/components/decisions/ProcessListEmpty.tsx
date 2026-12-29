import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@op/sense/Empty';
import { cn } from '@op/sense/lib/utils';
import { LuLeaf } from 'react-icons/lu';

export const ProcessListEmpty = ({
  title,
  description,
  headingLevel = 'h2',
  className,
}: {
  title: string;
  description: string;
  headingLevel?: 'h2' | 'h3';
  className?: string;
}) => {
  const Heading = headingLevel;

  return (
    <Empty className={cn('py-12', className)}>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <LuLeaf className="size-6" />
        </EmptyMedia>
        <EmptyTitle render={<Heading />}>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
};
