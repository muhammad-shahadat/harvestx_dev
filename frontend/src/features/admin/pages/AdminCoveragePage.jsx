import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import PageHeader from '@/components/common/PageHeader';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import DeliveryRoutesTab from '@/features/admin/components/DeliveryRoutesTab';
import ServiceAreasTab from '@/features/admin/components/ServiceAreasTab';
import { useAccess } from '@/features/auth/useAccess';
import { PERMISSIONS, ROLES } from '@/lib/constants';

/** /admin/coverage: service areas and delivery routes. Admins with `settings` change them; logistics staff only read. */
export default function AdminCoveragePage() {
  const { t } = useTranslation();
  const { user, can } = useAccess();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'routes' ? 'routes' : 'areas';
  const canEdit = user?.role === ROLES.ADMIN && can(PERMISSIONS.SETTINGS);

  function changeTab(next) {
    // Each tab pages on its own: drop the page and the district filter.
    setParams(next === 'routes' ? { tab: 'routes' } : {}, { replace: true });
  }

  return (
    <div className="space-y-6">
      <PageHeader title={t('catalogue.coverage.title')} subtitle={t('catalogue.coverage.subtitle')} />
      {!canEdit && (
        <Alert>
          <AlertDescription>{t('catalogue.coverage.readOnly')}</AlertDescription>
        </Alert>
      )}
      <Tabs value={tab} onValueChange={changeTab}>
        <TabsList>
          <TabsTrigger value="areas" className="min-h-11">{t('catalogue.coverage.areasTab')}</TabsTrigger>
          <TabsTrigger value="routes" className="min-h-11">{t('catalogue.coverage.routesTab')}</TabsTrigger>
        </TabsList>
        <TabsContent value="areas" className="mt-4">
          <ServiceAreasTab canEdit={canEdit} />
        </TabsContent>
        <TabsContent value="routes" className="mt-4">
          <DeliveryRoutesTab canEdit={canEdit} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
