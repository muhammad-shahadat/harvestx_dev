import { useTranslation } from 'react-i18next';
import DateTime from '@/components/common/DateTime';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import EvidenceList from '@/features/complaints/components/EvidenceList';
import { evidenceOf } from '@/features/complaints/complaintRules';

/** One reply: who wrote it, when, the text and its photos. */
function Reply({ complaint, response }) {
  const { t } = useTranslation();
  const mine = response.author_role === complaint.my_role;
  return (
    <li className="space-y-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 font-medium">
          {t(`complaints.author.${response.author_role}`)}
          {mine && <Badge variant="neutral">{t('complaints.author.you')}</Badge>}
        </p>
        <p className="text-sm text-muted-foreground">
          <DateTime value={response.created_at} />
        </p>
      </div>
      <p className="whitespace-pre-wrap break-words">{response.body}</p>
      <EvidenceList complaintId={complaint.id} items={evidenceOf(complaint.evidence, response.id)} />
    </li>
  );
}

/** The replies of a complaint, oldest first, with their photos (opened on click). */
export default function ComplaintThread({ complaint }) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t('complaints.thread.title')}</CardTitle>
      </CardHeader>
      <CardContent>
        {complaint.responses.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('complaints.thread.empty')}</p>
        ) : (
          <ul className="space-y-3">
            {complaint.responses.map((response) => (
              <Reply key={response.id} complaint={complaint} response={response} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
