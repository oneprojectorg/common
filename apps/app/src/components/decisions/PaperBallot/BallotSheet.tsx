import { useLocale } from 'next-intl';
import { QRCodeSVG } from 'qrcode.react';
import type { CSSProperties, ReactNode } from 'react';

import { getLocaleDirection, useTranslations } from '@/lib/i18n';

import {
  BALLOT_SHEET_CONTENT,
  BALLOT_SHEET_FOOTER,
  BALLOT_SHEET_HEADING,
  BALLOT_SHEET_INSTRUCTIONS,
  BALLOT_SHEET_LOGO,
  BALLOT_SHEET_NUMBER,
  BALLOT_SHEET_PAGE,
  BALLOT_SHEET_QR_CODE,
  BALLOT_SHEET_REGISTRATION_MARK,
  BALLOT_SHEET_TABLE,
} from './ballotSheetGeometry';

export interface BallotSheetContent {
  decisionName: string;
  /** Printed as the large title. Null prints the decision name there. */
  categoryName: string | null;
  rankCount: number;
  /** Points for each rank, first rank first. Null omits the points sentence. */
  rankPoints: number[] | null;
  /** Formatted amount. Null omits the budget sentence. */
  budget: string | null;
  proposals: {
    id: string;
    shortCode: number;
    title: string;
    cost: string | null;
  }[];
}

export interface BallotSheetProps {
  content: BallotSheetContent;
  /** Printed zero-padded to six digits. */
  sheetNumber: number;
  /** Null prints no logo. */
  logoUrl: string | null;
  /** Absolute URL that the code links to. */
  decisionUrl: string;
}

export const BallotSheet = ({
  content,
  sheetNumber,
  logoUrl,
  decisionUrl,
}: BallotSheetProps) => {
  const t = useTranslations('paperBallot');
  const locale = useLocale();
  const { decisionName, categoryName, rankCount, proposals } = content;
  const ranks = Array.from({ length: rankCount }, (_, index) => index + 1);
  const rowStyle = getRowStyle(rankCount);

  return (
    <article
      className="ballot-sheet"
      style={PAGE_STYLE}
      dir={getLocaleDirection(locale)}
    >
      {REGISTRATION_MARK_CORNERS.map(({ id, style }) => (
        <span
          key={id}
          className="ballot-sheet-mark"
          style={{ ...REGISTRATION_MARK_SIZE, ...style }}
        />
      ))}

      {logoUrl ? (
        // A plain image: print needs the source file, not a copy resized for the screen.
        <img
          className="ballot-sheet-logo"
          style={LOGO_STYLE}
          src={logoUrl}
          alt=""
        />
      ) : null}

      {categoryName === null ? null : (
        <p className="ballot-sheet-overline" style={OVERLINE_STYLE} dir="auto">
          {decisionName}
        </p>
      )}
      <h1 className="ballot-sheet-title" style={TITLE_STYLE} dir="auto">
        {categoryName ?? decisionName}
      </h1>

      <div className="ballot-sheet-qr-code" style={QR_CODE_STYLE}>
        <QRCodeSVG
          value={decisionUrl}
          size={BALLOT_SHEET_QR_CODE.size}
          level="M"
          marginSize={0}
        />
      </div>

      <section className="ballot-sheet-instructions" style={INSTRUCTIONS_STYLE}>
        <div className="ballot-sheet-instructions-header">
          <h2 className="ballot-sheet-instructions-heading">
            {t('howToVoteHeading')}
          </h2>
          <p className="ballot-sheet-sample">
            {t('fillCircleHint')}
            <span
              className="ballot-sheet-sample-circle"
              style={SAMPLE_CIRCLE_STYLE}
            />
          </p>
        </div>
        <ul className="ballot-sheet-rules">
          <li>{t('rankInstruction', { count: rankCount })}</li>
          <li>{t('circleRule', { count: rankCount })}</li>
        </ul>
        <BallotSheetScoring content={content} />
      </section>

      <table className="ballot-sheet-table" style={TABLE_STYLE}>
        <thead>
          <tr className="ballot-sheet-header-row" style={rowStyle.header}>
            <th className="ballot-sheet-number">{t('numberColumnHeading')}</th>
            <th>{t('proposalColumnHeading')}</th>
            <th className="ballot-sheet-cost" style={COST_STYLE}>
              {t('costColumnHeading')}
            </th>
            {ranks.map((rank) => (
              <th key={rank} className="ballot-sheet-rank">
                {t('rankOrdinal', { rank })}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {proposals.map((proposal, index) => (
            <tr
              key={proposal.id}
              className="ballot-sheet-row"
              style={rowStyle.row}
            >
              <td className="ballot-sheet-number">{index + 1}</td>
              <td className="ballot-sheet-proposal" dir="auto">
                {proposal.title}
              </td>
              <td className="ballot-sheet-cost" style={COST_STYLE}>
                {proposal.cost === null ? null : <bdi>{proposal.cost}</bdi>}
              </td>
              {ranks.map((rank) => (
                <td key={rank} className="ballot-sheet-rank">
                  <span className="ballot-sheet-circle" style={CIRCLE_STYLE} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      <footer className="ballot-sheet-footer" style={FOOTER_STYLE}>
        <p>
          {categoryName === null
            ? t.rich('footer', { decision: decisionName, bdi: isolate })
            : t.rich('footerWithCategory', {
                decision: decisionName,
                category: categoryName,
                bdi: isolate,
              })}
        </p>
      </footer>

      <p className="ballot-sheet-sheet-number" style={SHEET_NUMBER_STYLE}>
        {t.rich('sheetNumber', {
          number: String(sheetNumber).padStart(
            BALLOT_SHEET_NUMBER.digitCount,
            '0',
          ),
          label: (chunks) => (
            <span className="ballot-sheet-sheet-number-label">{chunks}</span>
          ),
          digits: (chunks) => (
            <span className="ballot-sheet-sheet-number-digits" dir="ltr">
              {chunks}
            </span>
          ),
        })}
      </p>
    </article>
  );
};

/** How ranks become points, and where the funding stops. */
const BallotSheetScoring = ({ content }: { content: BallotSheetContent }) => {
  const t = useTranslations('paperBallot');
  const locale = useLocale();
  const { categoryName, rankCount, rankPoints, budget } = content;

  if (rankPoints === null && budget === null) {
    return null;
  }

  return (
    <p className="ballot-sheet-scoring">
      {rankPoints === null
        ? null
        : t('pointsSentence', {
            choices: new Intl.ListFormat(locale, {
              style: 'long',
              type: 'conjunction',
            }).format(
              rankPoints
                .slice(0, rankCount)
                .map((points, index) =>
                  index === 0
                    ? t('firstChoicePoints', { rank: index + 1, points })
                    : t('nextChoicePoints', { rank: index + 1, points }),
                ),
            ),
          })}
      {rankPoints === null || budget === null ? null : ' '}
      <BallotSheetBudgetSentence categoryName={categoryName} budget={budget} />
    </p>
  );
};

const BallotSheetBudgetSentence = ({
  categoryName,
  budget,
}: Pick<BallotSheetContent, 'categoryName' | 'budget'>) => {
  const t = useTranslations('paperBallot');

  if (budget === null) {
    return null;
  }

  if (categoryName === null) {
    return t.rich('fundedUntilBudget', { budget, bdi: isolate });
  }

  return t.rich('fundedUntilCategoryBudget', {
    category: categoryName,
    budget,
    bdi: isolate,
  });
};

const isolate = (chunks: ReactNode) => <bdi>{chunks}</bdi>;

const PAGE_STYLE: CSSProperties = {
  width: BALLOT_SHEET_PAGE.width,
  height: BALLOT_SHEET_PAGE.height,
};

const REGISTRATION_MARK_SIZE: CSSProperties = {
  width: BALLOT_SHEET_REGISTRATION_MARK.size,
  height: BALLOT_SHEET_REGISTRATION_MARK.size,
};

const REGISTRATION_MARK_CORNERS: { id: string; style: CSSProperties }[] = [
  {
    id: 'top-start',
    style: {
      top: BALLOT_SHEET_REGISTRATION_MARK.inset,
      insetInlineStart: BALLOT_SHEET_REGISTRATION_MARK.inset,
    },
  },
  {
    id: 'top-end',
    style: {
      top: BALLOT_SHEET_REGISTRATION_MARK.inset,
      insetInlineEnd: BALLOT_SHEET_REGISTRATION_MARK.inset,
    },
  },
  {
    id: 'bottom-start',
    style: {
      bottom: BALLOT_SHEET_REGISTRATION_MARK.inset,
      insetInlineStart: BALLOT_SHEET_REGISTRATION_MARK.inset,
    },
  },
  {
    id: 'bottom-end',
    style: {
      bottom: BALLOT_SHEET_REGISTRATION_MARK.inset,
      insetInlineEnd: BALLOT_SHEET_REGISTRATION_MARK.inset,
    },
  },
];

const LOGO_STYLE: CSSProperties = {
  top: BALLOT_SHEET_LOGO.top,
  insetInlineStart: BALLOT_SHEET_CONTENT.inlineStart,
  height: BALLOT_SHEET_LOGO.height,
  maxWidth: BALLOT_SHEET_LOGO.maxWidth,
};

const HEADING_WIDTH =
  BALLOT_SHEET_QR_CODE.inlineStart -
  BALLOT_SHEET_CONTENT.inlineStart -
  BALLOT_SHEET_INSTRUCTIONS.padding;

const OVERLINE_STYLE: CSSProperties = {
  top: BALLOT_SHEET_HEADING.overlineTop,
  insetInlineStart: BALLOT_SHEET_CONTENT.inlineStart,
  width: HEADING_WIDTH,
};

const TITLE_STYLE: CSSProperties = {
  top: BALLOT_SHEET_HEADING.titleTop,
  insetInlineStart: BALLOT_SHEET_CONTENT.inlineStart,
  width: HEADING_WIDTH,
};

const QR_CODE_STYLE: CSSProperties = {
  top: BALLOT_SHEET_QR_CODE.top,
  insetInlineStart: BALLOT_SHEET_QR_CODE.inlineStart,
  width: BALLOT_SHEET_QR_CODE.size,
  height: BALLOT_SHEET_QR_CODE.size,
};

const INSTRUCTIONS_STYLE: CSSProperties = {
  top: BALLOT_SHEET_INSTRUCTIONS.top,
  insetInlineStart: BALLOT_SHEET_CONTENT.inlineStart,
  width: BALLOT_SHEET_CONTENT.width,
  paddingBlock: BALLOT_SHEET_INSTRUCTIONS.paddingBlock,
  paddingInline: BALLOT_SHEET_INSTRUCTIONS.padding,
  borderWidth: BALLOT_SHEET_INSTRUCTIONS.borderWidth,
  borderRadius: BALLOT_SHEET_INSTRUCTIONS.radius,
};

const SAMPLE_CIRCLE_STYLE: CSSProperties = {
  width: BALLOT_SHEET_INSTRUCTIONS.sampleCircleDiameter,
  height: BALLOT_SHEET_INSTRUCTIONS.sampleCircleDiameter,
};

const TABLE_STYLE: CSSProperties = {
  top: BALLOT_SHEET_TABLE.headerTop,
  insetInlineStart: BALLOT_SHEET_CONTENT.inlineStart,
  width: BALLOT_SHEET_CONTENT.width,
};

const COST_TO_RANK_COLUMN =
  BALLOT_SHEET_TABLE.costToFirstCircle - BALLOT_SHEET_TABLE.rankColumnPitch / 2;

const COST_STYLE: CSSProperties = { paddingInlineEnd: COST_TO_RANK_COLUMN };

const CIRCLE_STYLE: CSSProperties = {
  width: BALLOT_SHEET_TABLE.circleDiameter,
  height: BALLOT_SHEET_TABLE.circleDiameter,
  borderWidth: BALLOT_SHEET_TABLE.circleStrokeWidth,
};

const FOOTER_STYLE: CSSProperties = {
  top: BALLOT_SHEET_FOOTER.ruleTop,
  insetInlineStart: BALLOT_SHEET_CONTENT.inlineStart,
  width: BALLOT_SHEET_CONTENT.width,
  borderTopWidth: BALLOT_SHEET_FOOTER.ruleWidth,
  paddingTop: BALLOT_SHEET_FOOTER.paddingTop,
  // Room for the sheet number and its label, which sit on the same line.
  paddingInlineEnd: BALLOT_SHEET_NUMBER.width * 2.5,
};

const SHEET_NUMBER_STYLE: CSSProperties = {
  top: BALLOT_SHEET_NUMBER.top,
  insetInlineEnd: BALLOT_SHEET_PAGE.width - BALLOT_SHEET_CONTENT.inlineEnd,
  height: BALLOT_SHEET_NUMBER.height,
  fontSize: BALLOT_SHEET_NUMBER.fontSize,
  lineHeight: `${BALLOT_SHEET_NUMBER.height}px`,
};

const getRowStyle = (
  rankCount: number,
): { header: CSSProperties; row: CSSProperties } => {
  const gridTemplateColumns = [
    `${BALLOT_SHEET_TABLE.titleInlineStart - BALLOT_SHEET_TABLE.numberInlineStart}px`,
    'minmax(0, 1fr)',
    `${BALLOT_SHEET_TABLE.costWidth + COST_TO_RANK_COLUMN}px`,
    `repeat(${rankCount}, ${BALLOT_SHEET_TABLE.rankColumnPitch}px)`,
  ].join(' ');

  return {
    header: {
      gridTemplateColumns,
      height: BALLOT_SHEET_TABLE.rowsTop - BALLOT_SHEET_TABLE.headerTop,
      borderBottomWidth: BALLOT_SHEET_TABLE.headerRuleWidth,
    },
    row: {
      gridTemplateColumns,
      height: BALLOT_SHEET_TABLE.rowHeight,
      borderBottomWidth: BALLOT_SHEET_TABLE.rowRuleWidth,
    },
  };
};
