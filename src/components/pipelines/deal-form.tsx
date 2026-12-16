'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { CURRENCIES } from '@/lib/currency';
import { contactSearchFilter } from '@/lib/contacts/search-filter';
import {
  CONTACT_PICKER_LIMIT,
  withSelectedContact,
} from '@/lib/contacts/contact-picker';
import { sortByPosition } from '@/lib/pipelines/stage-sync';
import { contactHandle } from '@/lib/whatsapp/wa-identity';
import type {
  Contact,
  Conversation,
  Deal,
  DealStatus,
  PipelineStage,
  Profile,
} from '@/types';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Avatar } from '@/components/boardui/base/avatar/avatar';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/boardui/base/segmented-control/segmented-control';
import { Radio, RadioGroup } from 'react-aria-components';
import { cx } from '@/components/boardui/utils/cx';
import { RiChat3Line, RiCloseLine } from '@remixicon/react';
import { Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';

/** Sentinel for "no owner" — base-ui Select cannot hold an empty value. */
const NO_OWNER = '__none__';

interface DealFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  deal?: Deal | null;
  pipelineId: string;
  stages: PipelineStage[];
  defaultStageId?: string;
  onSaved: () => void;
}

function initials(name?: string, fallback?: string) {
  const source = (name || fallback || '?').trim();
  if (!source) return '?';
  return source.charAt(0).toUpperCase();
}

/** Small uppercase field caption, matching the drawer label rhythm. */
const FIELD_LABEL =
  'text-[11px] font-medium tracking-wider text-text-tertiary uppercase';

/**
 * Deal capture.
 *
 * The drawer reads top to bottom the way a deal is actually decided: what
 * it is (the title, large enough to be the heading), where it sits (the
 * stage picker shows the whole pipeline instead of hiding it in a
 * dropdown), then the numbers and the people on one inset properties
 * panel, and finally the notes.
 *
 * The contact picker is one control, not two: search, then pick from what
 * came back, then the chosen contact replaces the search box. The old
 * version stacked a search field on top of a select, so you could never
 * see who you had actually selected.
 */
export function DealForm({
  open,
  onOpenChange,
  deal,
  pipelineId,
  stages,
  defaultStageId,
  onSaved,
}: DealFormProps) {
  const t = useTranslations('Pipelines.form');
  const supabase = createClient();
  const { accountId, defaultCurrency } = useAuth();

  const [title, setTitle] = useState('');
  const [value, setValue] = useState('');
  const [currency, setCurrency] = useState(defaultCurrency);
  const [contactId, setContactId] = useState('');
  const [stageId, setStageId] = useState('');
  const [assignedTo, setAssignedTo] = useState('');
  const [expectedCloseDate, setExpectedCloseDate] = useState('');
  const [notes, setNotes] = useState('');

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [contactSearch, setContactSearch] = useState('');
  const [pickedContact, setPickedContact] = useState<Contact | null>(null);
  const contactSearchSeq = useRef(0);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [linkedConversation, setLinkedConversation] =
    useState<Conversation | null>(null);

  const [saving, setSaving] = useState(false);
  const [statusAction, setStatusAction] = useState<DealStatus | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const sortedStages = sortByPosition(stages);

  // Reset the form fields every time the sheet opens or its input
  // props change. This is a legitimate prop-driven sync; the rule is
  // over-cautious here, hence the block-level disable.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!open) return;
    setConfirmDelete(false);
    setContactSearch('');
    setPickedContact(deal?.contact ?? null);
    if (deal) {
      setTitle(deal.title);
      setValue(String(deal.value ?? ''));
      setCurrency(deal.currency || defaultCurrency);
      // contact_id is nullable when the contact has been deleted
      // (migration 004: ON DELETE SET NULL). "" means "no selection".
      setContactId(deal.contact_id ?? '');
      setStageId(deal.stage_id);
      setAssignedTo(deal.assigned_to ?? '');
      setExpectedCloseDate(deal.expected_close_date ?? '');
      setNotes(deal.notes ?? '');
    } else {
      setTitle('');
      setValue('');
      setCurrency(defaultCurrency);
      setContactId('');
      setStageId(defaultStageId || stages[0]?.id || '');
      setAssignedTo('');
      setExpectedCloseDate('');
      setNotes('');
    }
  }, [open, deal, defaultStageId, stages, defaultCurrency]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Load supporting data once the sheet is open
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      const p = await supabase.from('profiles').select('*').order('full_name');
      if (cancelled) return;
      setProfiles((p.data ?? []) as Profile[]);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, supabase]);

  useEffect(() => {
    if (!open || !accountId) return;
    const seq = ++contactSearchSeq.current;
    const timer = setTimeout(
      async () => {
        let query = supabase
          .from('contacts')
          .select('*')
          .eq('account_id', accountId)
          .order('name')
          .limit(CONTACT_PICKER_LIMIT);
        const filter = contactSearchFilter(contactSearch);
        if (filter) query = query.or(filter);
        const { data, error } = await query;
        if (seq !== contactSearchSeq.current || error) return;
        setContacts((data ?? []) as Contact[]);
      },
      contactSearch ? 250 : 0
    );
    return () => clearTimeout(timer);
  }, [open, accountId, contactSearch, supabase]);

  const contactOptions = withSelectedContact(
    contacts,
    contacts.find((c) => c.id === contactId) ??
      (pickedContact?.id === contactId ? pickedContact : null)
  );
  const selectedContact =
    contactOptions.find((c) => c.id === contactId) ?? null;

  // Fetch linked conversation for the selected contact (newest open one).
  // Clearing on no-selection is sync with prop state; the populated
  // case runs setLinkedConversation inside the async fetch callback.
  useEffect(() => {
    if (!open || !contactId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLinkedConversation(null);
      return;
    }
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from('conversations')
        .select('*')
        .eq('contact_id', contactId)
        .order('last_message_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (cancelled) return;
      setLinkedConversation((data as Conversation | null) ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, contactId, supabase]);

  function pickContact(contact: Contact) {
    setContactId(contact.id);
    setPickedContact(contact);
    setContactSearch('');
  }

  function clearContact() {
    setContactId('');
    setPickedContact(null);
  }

  async function handleSave() {
    if (!title.trim() || !contactId || !stageId) {
      toast.error(t('toastRequired'));
      return;
    }
    setSaving(true);

    const payload = {
      title: title.trim(),
      value: parseFloat(value) || 0,
      currency,
      contact_id: contactId,
      pipeline_id: pipelineId,
      stage_id: stageId,
      assigned_to: assignedTo || null,
      notes: notes.trim() || null,
      expected_close_date: expectedCloseDate || null,
    };

    if (deal) {
      const { error } = await supabase
        .from('deals')
        .update(payload)
        .eq('id', deal.id);
      if (error) {
        toast.error(t('toastFailedSave'));
        setSaving(false);
        return;
      }
    } else {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) {
        toast.error(t('toastNotSignedIn'));
        setSaving(false);
        return;
      }
      if (!accountId) {
        toast.error(t('toastNotLinked'));
        setSaving(false);
        return;
      }
      const { error } = await supabase.from('deals').insert({
        ...payload,
        user_id: user.id,
        account_id: accountId,
        status: 'open',
      });
      if (error) {
        toast.error(t('toastFailedCreate'));
        setSaving(false);
        return;
      }
    }

    setSaving(false);
    toast.success(deal ? t('toastUpdated') : t('toastCreated'));
    onOpenChange(false);
    onSaved();
  }

  async function handleStatusChange(status: DealStatus) {
    if (!deal || deal.status === status) return;
    setStatusAction(status);
    const { error } = await supabase
      .from('deals')
      .update({ status })
      .eq('id', deal.id);
    setStatusAction(null);
    if (error) {
      toast.error(t('toastFailedStatus'));
      return;
    }
    toast.success(
      status === 'won'
        ? t('toastMarkedWon')
        : status === 'lost'
          ? t('toastMarkedLost')
          : t('toastReopened')
    );
    onOpenChange(false);
    onSaved();
  }

  async function handleDelete() {
    if (!deal) return;
    setDeleting(true);
    const { error } = await supabase.from('deals').delete().eq('id', deal.id);
    setDeleting(false);
    if (error) {
      toast.error(t('toastFailedDelete'));
      return;
    }
    toast.success(t('toastDeleted'));
    setConfirmDelete(false);
    onOpenChange(false);
    onSaved();
  }

  const currentStatus: DealStatus =
    deal?.status === 'won' || deal?.status === 'lost' ? deal.status : 'open';

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        showCloseButton={false}
        className="w-full gap-0 p-0 sm:max-w-lg"
      >
        <div className="flex h-full flex-col">
          {/* Top bar: what this is, and the two things you can do to the
              whole drawer from here. */}
          <div className="border-border-button-default flex shrink-0 items-center justify-between gap-3 border-b px-5 py-3.5">
            <SheetTitle className="text-base font-semibold tracking-tight">
              {deal ? t('editDeal') : t('newDeal')}
            </SheetTitle>
            <div className="flex items-center gap-1.5">
              {deal && !confirmDelete && (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  aria-label={t('deleteDeal')}
                  title={t('deleteDeal')}
                  className="text-foreground-icon-secondary hover:bg-status-rose-background hover:text-status-rose-text focus-visible:ring-border-focus-ring flex size-8 cursor-pointer items-center justify-center rounded-lg transition-colors outline-none focus-visible:ring-2"
                >
                  <Trash2 className="size-4" aria-hidden />
                </button>
              )}
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                aria-label={t('close')}
                className="text-foreground-icon-secondary hover:bg-background-tertiary-default hover:text-foreground-icon-primary focus-visible:ring-border-focus-ring flex size-8 cursor-pointer items-center justify-center rounded-lg transition-colors outline-none focus-visible:ring-2"
              >
                <RiCloseLine className="size-4" aria-hidden />
              </button>
            </div>
          </div>

          {deal && confirmDelete && (
            <div className="border-border-button-default bg-status-rose-background flex shrink-0 items-center justify-between gap-2 border-b px-5 py-2.5">
              <span className="text-body-2-regular text-status-rose-text">
                {t('deletePrompt')}
              </span>
              <div className="flex shrink-0 gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirmDelete(false)}
                  disabled={deleting}
                >
                  {t('cancel')}
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={handleDelete}
                  disabled={deleting}
                >
                  {deleting ? t('deleting') : t('confirm')}
                </Button>
              </div>
            </div>
          )}

          <div className="flex-1 space-y-6 overflow-y-auto p-5">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="deal-title" className={FIELD_LABEL}>
                {t('title')}
              </Label>
              <Input
                id="deal-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t('titlePlaceholder')}
                className="h-auto px-3 py-2 text-base font-semibold"
              />
            </div>

            {/* Stage. The whole pipeline is visible, because "where does this
                sit" is the question the board exists to answer. aria-label
                rather than a nested <Label>: the visible label above is a
                plain <label> with nothing to point at. */}
            <section className="flex flex-col gap-2">
              <span className={FIELD_LABEL}>{t('stage')}</span>
              <RadioGroup
                aria-label={t('stage')}
                value={stageId}
                onChange={(next) => setStageId(String(next))}
                className="flex flex-wrap gap-1.5"
              >
                {sortedStages.map((s) => (
                  <Radio
                    key={s.id}
                    value={s.id}
                    className={({ isSelected }) =>
                      cx(
                        'inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors outline-none',
                        'focus-visible:ring-border-focus-ring focus-visible:ring-2',
                        isSelected
                          ? 'border-primary/30 bg-primary-soft text-primary'
                          : 'border-border-button-default bg-background-primary-default text-text-tertiary hover:border-border-button-hover hover:text-text-primary'
                      )
                    }
                  >
                    <span
                      aria-hidden
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: s.color }}
                    />
                    {s.name}
                  </Radio>
                ))}
              </RadioGroup>
            </section>

            {/* The numbers and the people, on one inset panel. */}
            <div className="border-border-button-default bg-background-secondary-default grid grid-cols-1 gap-3.5 rounded-xl border p-3.5 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="deal-value" className={FIELD_LABEL}>
                  {t('value')}
                </Label>
                <Input
                  id="deal-value"
                  type="number"
                  inputMode="decimal"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  placeholder="0"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <span className={FIELD_LABEL}>{t('currency')}</span>
                <Select
                  value={currency}
                  onValueChange={(next) => setCurrency(next ?? defaultCurrency)}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CURRENCIES.map((c) => (
                      <SelectItem key={c.code} value={c.code}>
                        {c.code}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <span className={FIELD_LABEL}>{t('assignedTo')}</span>
                <Select
                  value={assignedTo || NO_OWNER}
                  onValueChange={(next) =>
                    setAssignedTo(next === NO_OWNER || !next ? '' : next)
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_OWNER}>{t('unassigned')}</SelectItem>
                    {profiles.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.full_name || p.email}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="deal-close-date" className={FIELD_LABEL}>
                  {t('expectedCloseDate')}
                </Label>
                <Input
                  id="deal-close-date"
                  type="date"
                  value={expectedCloseDate}
                  onChange={(e) => setExpectedCloseDate(e.target.value)}
                />
              </div>
            </div>

            {/* Contact: search, pick, and the choice replaces the search. */}
            <section className="flex flex-col gap-2">
              <Label htmlFor="deal-contact-search" className={FIELD_LABEL}>
                {t('contact')}
              </Label>
              {selectedContact ? (
                <div className="border-border-button-default bg-background-primary-default flex items-center gap-2.5 rounded-lg border px-2.5 py-2">
                  <Avatar
                    size="sm"
                    initials={initials(
                      selectedContact.name,
                      contactHandle(selectedContact)
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-body-medium text-text-primary truncate">
                      {selectedContact.name || contactHandle(selectedContact)}
                    </p>
                    <p className="text-caption-1-regular text-text-tertiary truncate">
                      {contactHandle(selectedContact)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={clearContact}
                    aria-label={t('clearContact')}
                    className="text-foreground-icon-secondary hover:bg-background-tertiary-default hover:text-foreground-icon-primary focus-visible:ring-border-focus-ring flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors outline-none focus-visible:ring-2"
                  >
                    <RiCloseLine className="size-4" aria-hidden />
                  </button>
                </div>
              ) : (
                <>
                  <Input
                    id="deal-contact-search"
                    value={contactSearch}
                    onChange={(e) => setContactSearch(e.target.value)}
                    placeholder={t('searchContacts')}
                  />
                  <div className="border-border-button-default max-h-52 overflow-y-auto rounded-lg border">
                    {contactOptions.length === 0 ? (
                      <p className="text-body-2-regular text-text-tertiary px-3 py-4 text-center">
                        {t('noContactsFound')}
                      </p>
                    ) : (
                      contactOptions.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => pickContact(c)}
                          className="hover:bg-background-secondary-default focus-visible:bg-background-secondary-default flex w-full cursor-pointer items-center gap-2.5 px-2.5 py-2 text-left transition-colors outline-none first:rounded-t-lg last:rounded-b-lg"
                        >
                          <Avatar
                            size="sm"
                            initials={initials(c.name, contactHandle(c))}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="text-body-medium text-text-primary block truncate">
                              {c.name || contactHandle(c)}
                            </span>
                            <span className="text-caption-1-regular text-text-tertiary block truncate">
                              {contactHandle(c)}
                            </span>
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </>
              )}

              {linkedConversation && (
                <Link
                  href={'/inbox?c=' + linkedConversation.id}
                  className="text-body-2-medium text-link inline-flex items-center gap-1.5 self-start hover:underline"
                >
                  <RiChat3Line className="size-4" aria-hidden />
                  {t('linkToConversation')}
                </Link>
              )}
            </section>

            <section className="flex flex-col gap-1.5">
              <Label htmlFor="deal-notes" className={FIELD_LABEL}>
                {t('notes')}
              </Label>
              <Textarea
                id="deal-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('notesPlaceholder')}
                className="min-h-[100px] resize-none text-xs leading-relaxed"
              />
            </section>

            {/* Status is only meaningful once the deal exists. One control
                instead of two buttons plus a "reopen" escape hatch. */}
            {deal && (
              <section className="flex flex-col gap-2">
                <span className={FIELD_LABEL}>{t('status')}</span>
                <SegmentedControl
                  aria-label={t('status')}
                  selectedKeys={[currentStatus]}
                  onSelectionChange={(keys) => {
                    const next = [...keys][0];
                    if (next) void handleStatusChange(next as DealStatus);
                  }}
                  isDisabled={!!statusAction}
                >
                  <SegmentedControlItem id="open">
                    {t('statusOpen')}
                  </SegmentedControlItem>
                  <SegmentedControlItem id="won">
                    {t('statusWon')}
                  </SegmentedControlItem>
                  <SegmentedControlItem id="lost">
                    {t('statusLost')}
                  </SegmentedControlItem>
                </SegmentedControl>
                {statusAction && (
                  <p className="text-body-2-regular text-text-tertiary flex items-center gap-1.5">
                    <Loader2 className="size-3.5 animate-spin" aria-hidden />
                    {t('saving')}
                  </p>
                )}
              </section>
            )}
          </div>

          {/* The primary action sits on the right and is the only filled
              button; cancel stays quiet. */}
          <div className="border-border-button-default flex shrink-0 items-center gap-2 border-t px-5 py-3.5">
            <div className="ms-auto flex items-center gap-2">
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                {t('cancel')}
              </Button>
              <Button
                onClick={handleSave}
                disabled={saving || !title.trim() || !contactId || !stageId}
              >
                {saving
                  ? t('saving')
                  : deal
                    ? t('saveChanges')
                    : t('createDeal')}
              </Button>
            </div>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
