import { AppCalendarLocaleProvider } from '@/lib/i18n/AppCalendarLocaleProvider';

const ManageDecisionLayout = async ({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) => {
  const { locale } = await params;

  return (
    <AppCalendarLocaleProvider locale={locale}>
      {children}
    </AppCalendarLocaleProvider>
  );
};

export default ManageDecisionLayout;
