import { useEffect } from 'react';
import { BrowserRouter, useNavigate } from 'react-router';
import { TooltipProvider } from '@/components/ui/tooltip';
import AppRoutes from '@/routes/AppRoutes';
import ErrorBoundary from '@/routes/ErrorBoundary';
import { setNavigator } from '@/lib/session';
import { usePageTitle } from '@/hooks/usePageTitle';

/** Lets code outside React (the API client ending a session) move the router instead of reloading the page. Also keeps document.title in step with the route. */
function NavigatorBridge() {
  const navigate = useNavigate();
  usePageTitle();
  useEffect(() => {
    setNavigator((to) => navigate(to, { replace: true }));
  }, [navigate]);
  return null;
}

export default function App() {
  return (
    <ErrorBoundary>
      <TooltipProvider>
        <BrowserRouter>
          <NavigatorBridge />
          <AppRoutes />
        </BrowserRouter>
      </TooltipProvider>
    </ErrorBoundary>
  );
}
