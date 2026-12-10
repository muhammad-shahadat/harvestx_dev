import { useTranslation } from 'react-i18next';
import PageHeader from '@/components/common/PageHeader';
import { useAuthStore } from '@/stores/authStore';

/** Landing page of a signed-in user until the role's own home is built. */
export default function RoleHomePage() {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  return (
    <PageHeader
      title={t('home.welcome', { name: user?.full_name ?? '' })}
      subtitle={t(`home.role.${user?.role}`, { defaultValue: '' })}
    />
  );
}
