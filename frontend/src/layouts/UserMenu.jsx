import { Link } from 'react-router';
import { LogOut, UserRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuthStore } from '@/stores/authStore';
import { logout } from '@/features/auth/api';
import { MENU_LINKS } from '@/lib/navigation';

function initials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '');
}

/** Avatar button with the account menu: extra links for the role, My account, Log out. */
export default function UserMenu() {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const links = MENU_LINKS[user?.role] ?? [];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="size-11 rounded-full" aria-label={t('nav.account')}>
          <Avatar className="size-9">
            <AvatarFallback>{initials(user?.full_name).toUpperCase() || <UserRound className="size-5" />}</AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        <DropdownMenuLabel className="space-y-0.5">
          <p className="truncate font-medium">{user?.full_name}</p>
          <p className="truncate text-sm font-normal text-muted-foreground">{user?.email}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {links.map(({ to, label, icon: Icon }) => (
          <DropdownMenuItem key={to} asChild className="min-h-11">
            <Link to={to}>
              <Icon className="size-5" aria-hidden="true" />
              {t(label)}
            </Link>
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem asChild className="min-h-11">
          <Link to="/account">
            <UserRound className="size-5" aria-hidden="true" />
            {t('nav.account')}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="min-h-11" onSelect={() => logout()}>
          <LogOut className="size-5" aria-hidden="true" />
          {t('nav.logout')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
