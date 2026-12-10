import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Skeleton } from '@/components/ui/skeleton';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { STATUS_VARIANTS } from '@/lib/statusMap';
import { formatMoney } from '@/lib/format';
import ThemeToggle from '@/components/common/ThemeToggle';
import DevUiComponents from '@/pages/DevUiComponents';

const SWATCHES = [
  ['background', 'bg-background'],
  ['foreground', 'bg-foreground'],
  ['card', 'bg-card'],
  ['popover', 'bg-popover'],
  ['muted', 'bg-muted'],
  ['muted-foreground', 'bg-muted-foreground'],
  ['border', 'bg-border'],
  ['input', 'bg-input'],
  ['primary', 'bg-primary'],
  ['primary-foreground', 'bg-primary-foreground'],
  ['primary-hover', 'bg-primary-hover'],
  ['secondary', 'bg-secondary'],
  ['secondary-foreground', 'bg-secondary-foreground'],
  ['accent', 'bg-accent'],
  ['accent-foreground', 'bg-accent-foreground'],
  ['destructive', 'bg-destructive'],
  ['destructive-bg', 'bg-destructive-bg'],
  ['destructive-text', 'bg-destructive-text'],
  ['success', 'bg-success'],
  ['success-bg', 'bg-success-bg'],
  ['warning', 'bg-warning'],
  ['warning-bg', 'bg-warning-bg'],
  ['info', 'bg-info'],
  ['info-bg', 'bg-info-bg'],
  ['progress', 'bg-progress'],
  ['progress-bg', 'bg-progress-bg'],
  ['ring', 'bg-ring'],
  ['chart-1', 'bg-chart-1'],
  ['chart-2', 'bg-chart-2'],
  ['chart-3', 'bg-chart-3'],
  ['chart-4', 'bg-chart-4'],
  ['chart-5', 'bg-chart-5'],
  ['sidebar', 'bg-sidebar'],
  ['sidebar-foreground', 'bg-sidebar-foreground'],
  ['sidebar-primary', 'bg-sidebar-primary'],
  ['sidebar-accent', 'bg-sidebar-accent'],
  ['sidebar-border', 'bg-sidebar-border'],
  ['skeleton', 'bg-skeleton'],
  ['skeleton-shine', 'bg-skeleton-shine'],
];
const BADGE_VARIANTS = [
  'default',
  'secondary',
  'success',
  'warning',
  'info',
  'neutral',
  'danger',
  'progress',
  'destructive',
  'outline',
];

function Section({ title, children }) {
  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export default function DevUiPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'en' ? 'en' : 'bn';

  return (
    <main className="mx-auto max-w-6xl space-y-8 px-4 py-6 md:px-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold md:text-3xl">{t('dev.title')}</h1>
        <div className="flex gap-2">
          <ThemeToggle />
          <Button
            variant={lang === 'bn' ? 'default' : 'outline'}
            className="h-11"
            onClick={() => i18n.changeLanguage('bn')}
          >
            {t('common.bangla')}
          </Button>
          <Button
            variant={lang === 'en' ? 'default' : 'outline'}
            className="h-11"
            onClick={() => i18n.changeLanguage('en')}
          >
            {t('common.english')}
          </Button>
        </div>
      </div>

      <Section title={t('dev.colours')}>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-5">
          {SWATCHES.map(([name, cls]) => (
            <div key={name} className="space-y-1">
              <div className={`h-12 rounded-lg border ${cls}`} />
              <p className="text-sm text-muted-foreground">{name}</p>
            </div>
          ))}
        </div>
      </Section>

      <Section title={t('dev.type')}>
        <Card>
          <CardContent className="space-y-2 pt-6">
            <p className="text-2xl font-semibold md:text-3xl">{t('dev.pageTitle')} ১২৩ 123</p>
            <p className="text-lg font-semibold">{t('dev.sectionTitle')}</p>
            <p className="text-base">{t('dev.body')}</p>
            <p className="text-sm text-muted-foreground">{t('dev.secondary')}</p>
            <p className="text-base tabular-nums">{formatMoney('1250.5', lang)}</p>
          </CardContent>
        </Card>
      </Section>

      <Section title={t('dev.buttons')}>
        <div className="flex flex-wrap gap-3">
          <Button className="h-11">{t('dev.primary')}</Button>
          <Button className="h-11" variant="secondary">
            {t('common.save')}
          </Button>
          <Button className="h-11" variant="outline">
            {t('dev.outline')}
          </Button>
          <Button className="h-11" variant="ghost">
            {t('dev.ghost')}
          </Button>
          <Button className="h-11" variant="destructive">
            {t('dev.destructive')}
          </Button>
          <Button className="h-11" disabled>
            {t('dev.disabled')}
          </Button>
        </div>
      </Section>

      <Section title={t('dev.badges')}>
        <div className="space-y-4">
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">{t('dev.variants')}</p>
            <div className="flex flex-wrap gap-2">
              {BADGE_VARIANTS.map((variant) => (
                <Badge key={variant} variant={variant}>
                  {variant}
                </Badge>
              ))}
            </div>
          </div>
          {Object.entries(STATUS_VARIANTS).map(([kind, values]) => (
            <div key={kind} className="space-y-2">
              <p className="text-sm text-muted-foreground">{kind}</p>
              <div className="flex flex-wrap gap-2">
                {Object.entries(values).map(([value, variant]) => (
                  <Badge key={value} variant={variant}>
                    {t(`status.${kind}.${value}`)}
                  </Badge>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section title={t('dev.inputs')}>
        <Card>
          <CardContent className="max-w-2xl space-y-4 pt-6">
            <div className="space-y-2">
              <Label htmlFor="dev-name">{t('dev.name')}</Label>
              <Input id="dev-name" className="h-11" placeholder={t('dev.namePlaceholder')} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="dev-note">{t('dev.note')}</Label>
              <Textarea id="dev-note" placeholder={t('dev.notePlaceholder')} />
            </div>
            <div className="space-y-2">
              <Label>{t('dev.pickOne')}</Label>
              <Select>
                <SelectTrigger className="h-11 w-full">
                  <SelectValue placeholder={t('dev.pickOne')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="a">{t('common.yes')}</SelectItem>
                  <SelectItem value="b">{t('common.no')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-3">
              <Checkbox id="dev-agree" />
              <Label htmlFor="dev-agree">{t('dev.agree')}</Label>
            </div>
            <div className="flex items-center gap-3">
              <Switch id="dev-on" />
              <Label htmlFor="dev-on">{t('dev.on')}</Label>
            </div>
          </CardContent>
        </Card>
      </Section>

      <Section title={t('dev.skeletons')}>
        <Card>
          <CardHeader>
            <CardTitle>
              <Skeleton className="h-6 w-1/2" />
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-32 w-full" />
          </CardContent>
        </Card>
      </Section>
      <DevUiComponents />
    </main>
  );
}
