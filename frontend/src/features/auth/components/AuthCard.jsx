import { CircleAlert } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

/** Centred card for the sign-in pages. */
export default function AuthCard({ title, description, children }) {
  return (
    <div className="mx-auto w-full max-w-md py-4 md:py-10">
      <Card>
        <CardHeader>
          <CardTitle>
            <h1 className="text-2xl font-semibold leading-snug">{title}</h1>
          </CardTitle>
          {description && <CardDescription className="text-base">{description}</CardDescription>}
        </CardHeader>
        <CardContent className="space-y-4">{children}</CardContent>
      </Card>
    </div>
  );
}

/** Error panel with an icon and text (colour is never the only signal). */
export function FormAlert({ title, children }) {
  return (
    <Alert variant="destructive" className="bg-destructive-bg text-destructive-text">
      <CircleAlert aria-hidden="true" />
      {title && <AlertTitle>{title}</AlertTitle>}
      <AlertDescription className="text-destructive-text">{children}</AlertDescription>
    </Alert>
  );
}
