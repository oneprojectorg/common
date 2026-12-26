import { getPublicUrl } from '@/utils';
import type { ListedProject } from '@op/api/encoders';
import { FacePile } from '@op/sense/FacePile';
import { ProfileAvatar } from '@op/sense/ProfileAvatar';
import { useLocale } from 'next-intl';

/** The avatars of the first two stewards and every steward's name, truncated to their box. */
export const ProcessProjectStewards = ({
  stewards,
}: {
  stewards: ListedProject['stewards'];
}) => {
  const locale = useLocale();

  if (stewards.length === 0) {
    return null;
  }

  const names = new Intl.ListFormat(locale, {
    style: 'long',
    type: 'conjunction',
  }).format(stewards.map((steward) => steward.name));

  return (
    <div className="flex min-w-0 items-center gap-2">
      <FacePile
        className="shrink-0"
        items={stewards.slice(0, 2).map((steward) => (
          <ProfileAvatar
            key={steward.id}
            name={steward.name}
            src={getPublicUrl(steward.avatarImage?.name)}
            alt=""
            size="sm"
          />
        ))}
      />
      <span
        dir="auto"
        className="min-w-0 truncate ltr:text-left rtl:text-right"
      >
        {names}
      </span>
    </div>
  );
};
