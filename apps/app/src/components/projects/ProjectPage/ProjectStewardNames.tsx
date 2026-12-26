import { useLocale } from 'next-intl';

import { type ProjectSteward, ProjectStewardLink } from './ProjectStewardLink';

/**
 * The names of steward organizations as one list in the locale's form, each
 * name a link to its organization.
 */
export const ProjectStewardNames = ({
  stewards,
  linkClassName,
}: {
  /** A creator can be a person: give its `type` to link to its profile page. */
  stewards: Array<
    Pick<ProjectSteward, 'id' | 'name' | 'slug'> & { type?: string }
  >;
  linkClassName?: string;
}) => {
  const locale = useLocale();
  const nameParts = new Intl.ListFormat(locale, {
    style: 'long',
    type: 'conjunction',
  }).formatToParts(stewards.map((steward) => steward.name));
  // `formatToParts` keeps the input order, so the nth name part is the nth steward.
  const unnamedStewards = [...stewards];

  return (
    <>
      {nameParts.map((part) => {
        const steward =
          part.type === 'element' ? unnamedStewards.shift() : undefined;

        if (!steward) {
          return part.value;
        }

        return (
          <ProjectStewardLink
            key={steward.id}
            steward={steward}
            className={linkClassName}
          >
            <bdi>{part.value}</bdi>
          </ProjectStewardLink>
        );
      })}
    </>
  );
};
