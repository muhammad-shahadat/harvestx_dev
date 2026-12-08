import { useId, useRef, useState } from 'react';
import { CircleAlert, FileImage, RotateCw, Trash2, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { checkFile, formatFileSize, toFileItem } from '@/lib/files';
import { cn } from '@/lib/utils';

/**
 * Pick, drop or capture files. The list is controlled: `items` and `onChange(items)`; the owner sets
 * `status` and `progress` while it uploads. Types, max size and max count come in as props.
 * A file that fails a client check is not added; the reason is shown under the drop area.
 * `onRetry(item)` makes the retry button appear on a failed item.
 */
export default function FileUploader({
  label,
  hint,
  required = false,
  accept,
  maxBytes,
  maxCount = 1,
  capture = false,
  items,
  onChange,
  onRetry,
  disabled = false,
  error,
}) {
  const { t } = useTranslation();
  const id = useId();
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [rejections, setRejections] = useState([]);
  const full = maxCount > 1 && items.length >= maxCount;

  function addFiles(fileList) {
    const picked = Array.from(fileList ?? []);
    if (picked.length === 0) return;
    const problems = [];
    const accepted = [];
    for (const file of picked) {
      const problem = checkFile(file, { accept, maxBytes });
      if (problem === 'type') {
        problems.push(t('fileUploader.wrongType', { name: file.name }));
      } else if (problem === 'size') {
        problems.push(t('fileUploader.tooLarge', { name: file.name, max: formatFileSize(maxBytes) }));
      } else {
        accepted.push(file);
      }
    }
    let next = items;
    if (maxCount === 1) {
      // One slot: the new file replaces the old one.
      if (accepted.length > 0) next = [toFileItem(accepted[0])];
      if (accepted.length > 1) problems.push(t('fileUploader.tooMany', { count: maxCount }));
    } else {
      const room = maxCount - items.length;
      if (accepted.length > room) problems.push(t('fileUploader.tooMany', { count: maxCount }));
      next = [...items, ...accepted.slice(0, Math.max(room, 0)).map(toFileItem)];
    }
    setRejections(problems);
    if (next !== items) onChange(next);
    if (inputRef.current) inputRef.current.value = '';
  }

  const remove = (itemId) => {
    setRejections([]);
    onChange(items.filter((item) => item.id !== itemId));
  };

  const typeNames = accept.map((type) => type.replace('image/', '').toUpperCase()).join(', ');

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>
        {label}
        {required && <span aria-hidden="true"> *</span>}
      </Label>

      {!(maxCount === 1 && items.length === 1) && !full && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!disabled) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (!disabled) addFiles(e.dataTransfer.files);
          }}
          className={cn(
            'flex flex-col items-center gap-2 rounded-lg border-2 border-dashed p-4 text-center',
            dragging && 'border-primary bg-secondary',
            error && 'border-destructive',
          )}
        >
          <Upload className="size-6 text-muted-foreground" aria-hidden="true" />
          <p className="text-sm text-muted-foreground">
            {t('fileUploader.rules', { types: typeNames, max: formatFileSize(maxBytes) })}
          </p>
          <input
            ref={inputRef}
            id={id}
            type="file"
            className="sr-only"
            accept={accept.join(',')}
            multiple={maxCount > 1}
            capture={capture ? 'environment' : undefined}
            disabled={disabled}
            aria-invalid={error ? true : undefined}
            onChange={(e) => addFiles(e.target.files)}
          />
          <Button
            type="button"
            variant="outline"
            className="h-11"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
          >
            {capture ? t('fileUploader.takePhoto') : t('fileUploader.choose')}
          </Button>
        </div>
      )}

      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}

      {items.length > 0 && (
        <ul className="space-y-2">
          {items.map((item) => (
            <li key={item.id} className="space-y-2 rounded-lg border p-3">
              <div className="flex items-center gap-3">
                <FileImage className="size-6 shrink-0 text-muted-foreground" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{item.file.name}</p>
                  <p className="text-sm text-muted-foreground">{formatFileSize(item.file.size)}</p>
                </div>
                {item.status === 'error' && onRetry && (
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="size-11"
                    disabled={disabled}
                    aria-label={t('fileUploader.retry', { name: item.file.name })}
                    onClick={() => onRetry(item)}
                  >
                    <RotateCw className="size-5" aria-hidden="true" />
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-11"
                  disabled={disabled || item.status === 'uploading'}
                  aria-label={t('fileUploader.remove', { name: item.file.name })}
                  onClick={() => remove(item.id)}
                >
                  <Trash2 className="size-5" aria-hidden="true" />
                </Button>
              </div>
              {item.status === 'uploading' && (
                <div className="flex items-center gap-2">
                  <Progress
                    value={item.progress}
                    aria-label={t('fileUploader.uploading', { name: item.file.name })}
                    aria-valuenow={item.progress}
                  />
                  <span className="w-10 text-end text-sm tabular-nums">{item.progress}%</span>
                </div>
              )}
              {item.status === 'done' && <p className="text-sm text-success">{t('fileUploader.done')}</p>}
              {item.status === 'error' && item.error && (
                <p role="alert" className="flex items-start gap-1.5 text-sm text-destructive-text">
                  <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  {item.error}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      {rejections.length > 0 && (
        <ul role="alert" className="space-y-1">
          {rejections.map((text) => (
            <li key={text} className="flex items-start gap-1.5 text-sm text-destructive-text">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {text}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className="flex items-start gap-1.5 text-sm text-destructive-text">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}
    </div>
  );
}
