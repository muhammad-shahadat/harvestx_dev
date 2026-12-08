import { Component } from 'react';
import { withTranslation } from 'react-i18next';
import { TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Catches render errors so the user sees a page with a way out instead of a blank screen. */
class Boundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    // Only the message: stack traces and props can hold personal data.
    console.error('Render error:', error?.message);
  }

  render() {
    const { t, children } = this.props;
    if (!this.state.failed) return children;
    return (
      <div role="alert" className="flex min-h-svh flex-col items-center justify-center gap-4 px-4 text-center">
        <TriangleAlert className="size-14 text-destructive-text" aria-hidden="true" />
        <h1 className="text-2xl font-semibold">{t('errors.generic')}</h1>
        <div className="flex gap-3">
          <Button className="h-11" onClick={() => window.location.reload()}>
            {t('common.reload')}
          </Button>
          <Button className="h-11" variant="outline" asChild>
            <a href="/">{t('common.goHome')}</a>
          </Button>
        </div>
      </div>
    );
  }
}

export default withTranslation()(Boundary);
