'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Upload, Trash2, Mail, Copy } from 'lucide-react';

import { createClient } from '@/lib/supabase/client';
import { mediaProxyUrl } from '@/lib/storage/media-ref';
import { parseInternationalPhone } from '@/lib/whatsapp/phone-utils';
import { useAuth } from '@/hooks/use-auth';
import { useTheme } from '@/hooks/use-theme';
import { Button } from '@/components/ui/button';
import ProfileCard from '@/components/ui/profile-card';
import { Input } from '@/components/ui/input';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useTranslations } from 'next-intl';
import { SettingsPanel } from './settings-panel';
import {
  SETTINGS_CONTROL,
  SettingsFooter,
  SettingsGroup,
  SettingsRow,
} from './settings-rows';
import { BrowserNotificationsCard } from './browser-notifications-card';
import { ModePicker } from './mode-picker';

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const ALLOWED_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

// Rough email shape check — the real validator is Supabase Auth, which
// rejects anything malformed when we call updateUser({ email }). We
// just want to stop obvious typos before making a network call.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function ProfileForm() {
  const t = useTranslations('Settings.profile');
  const tRoles = useTranslations('Settings.roles');
  const tAppearance = useTranslations('Settings.appearance');
  const { user, profile, accountRole, refreshProfile } = useAuth();
  const { mode } = useTheme();
  const supabase = createClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  // What is currently persisted, so `dirty` can tell a real edit from
  // a retyped identical value.
  const [phoneSaved, setPhoneSaved] = useState('');
  const [title, setTitle] = useState('');
  const [titleSaved, setTitleSaved] = useState('');
  // Whether this database actually has the columns. `select('*')` omits a
  // column it does not know about, so an absent key is the signal that the
  // migration has not been applied — and a field whose column is missing
  // must never be sent, or the whole save fails on a raw PostgREST error.
  const [columns, setColumns] = useState({ phone: false, title: false });
  const [pendingAvatar, setPendingAvatar] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [removeAvatar, setRemoveAvatar] = useState(false);
  const [saving, setSaving] = useState(false);
  const [emailChangePending, setEmailChangePending] = useState(false);

  // Seed form state once the profile loads.
  useEffect(() => {
    if (!profile) return;
    setFullName(profile.full_name ?? '');
    setEmail(profile.email ?? '');
  }, [profile]);

  // `phone` and `title` are newer columns than the auth context's profile
  // select, so they are read here rather than through useAuth(): a
  // deployment that has not run migrations 081/082 yet must still load
  // the profile instead of failing the whole auth fetch on a missing
  // column. `select('*')` cannot fail on one, so a missing column just
  // leaves the field empty and is not worth an error toast.
  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    void createClient()
      .from('profiles')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled || error) return;
        const row = (data ?? {}) as Record<string, unknown>;
        setColumns({ phone: 'phone' in row, title: 'title' in row });
        const storedPhone = typeof row.phone === 'string' ? row.phone : '';
        const storedTitle = typeof row.title === 'string' ? row.title : '';
        setPhone(storedPhone);
        setPhoneSaved(storedPhone);
        setTitle(storedTitle);
        setTitleSaved(storedTitle);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  // Cleanup object URLs to avoid leaks.
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const currentAvatar =
    previewUrl ?? (!removeAvatar ? (profile?.avatar_url ?? null) : null);

  const initial = (fullName || profile?.full_name || profile?.email || 'U')
    .charAt(0)
    .toUpperCase();

  const onPickFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // reset so the same file can be re-picked
    if (!file) return;

    if (!ALLOWED_MIME.has(file.type)) {
      toast.error(t('unsupportedImage'), {
        description: t('unsupportedImageDesc'),
      });
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      toast.error(t('imageTooLarge'), {
        description: t('imageTooLargeDesc'),
      });
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPendingAvatar(file);
    setPreviewUrl(URL.createObjectURL(file));
    setRemoveAvatar(false);
  };

  const onRemoveAvatar = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPendingAvatar(null);
    setPreviewUrl(null);
    setRemoveAvatar(true);
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !profile) return;

    const trimmedName = fullName.trim();
    if (!trimmedName) {
      toast.error(t('nameRequired'));
      return;
    }
    const trimmedEmail = email.trim();
    if (!EMAIL_RE.test(trimmedEmail)) {
      toast.error(t('invalidEmail'));
      return;
    }
    // Blank is allowed — it clears the number. Anything else has to be
    // international format with a leading +, the same rule every other
    // phone entry point in the app enforces (issue #586).
    const trimmedPhone = phone.trim();
    if (trimmedPhone && !parseInternationalPhone(trimmedPhone)) {
      toast.error(t('invalidPhone'));
      return;
    }
    const trimmedTitle = title.trim();

    setSaving(true);
    try {
      let nextAvatarUrl: string | null = profile.avatar_url ?? null;

      // Upload a newly-staged image, if any.
      if (pendingAvatar) {
        const ext = pendingAvatar.name.split('.').pop()?.toLowerCase() || 'png';
        const path = `${user.id}/avatar-${Date.now()}.${ext}`;
        const { error: uploadError } = await supabase.storage
          .from('avatars')
          .upload(path, pendingAvatar, {
            cacheControl: '3600',
            upsert: true,
            contentType: pendingAvatar.type,
          });
        if (uploadError) {
          throw new Error(t('uploadFailed', { message: uploadError.message }));
        }
        nextAvatarUrl = mediaProxyUrl('avatars', path);
      } else if (removeAvatar) {
        nextAvatarUrl = null;
      }

      // Persist name + avatar to profiles.
      const { error: updateError } = await supabase
        .from('profiles')
        .update({
          full_name: trimmedName,
          avatar_url: nextAvatarUrl,
          // Never send a column this database does not have, and never send
          // one that did not change — a missing column fails the whole save
          // with a raw PostgREST error.
          ...(columns.phone && trimmedPhone !== phoneSaved
            ? { phone: trimmedPhone || null }
            : {}),
          ...(columns.title && trimmedTitle !== titleSaved
            ? { title: trimmedTitle || null }
            : {}),
        })
        .eq('user_id', user.id);
      if (updateError) {
        throw new Error(t('saveFailed', { message: updateError.message }));
      }
      // Set before the email branch below, which can return early on a
      // partial success — the phone is already persisted by this point.
      setPhoneSaved(trimmedPhone);
      setTitleSaved(trimmedTitle);

      // Email change goes through Supabase Auth, which emails a
      // confirmation to both the old and new addresses. We don't
      // touch profiles.email — Supabase will push the change there
      // after the user clicks the link (handled by the handle_new_user
      // trigger pattern in production deployments).
      let emailSent = false;
      if (trimmedEmail.toLowerCase() !== profile.email.toLowerCase()) {
        const { error: emailError } = await supabase.auth.updateUser({
          email: trimmedEmail,
        });
        if (emailError) {
          // Partial success: name/avatar saved but email didn't.
          toast.success(t('profileSaved'));
          toast.error(t('emailChangeFailed', { message: emailError.message }));
          setSaving(false);
          await refreshProfile();
          return;
        }
        emailSent = true;
      }

      setEmailChangePending(emailSent);
      setPendingAvatar(null);
      setPreviewUrl(null);
      setRemoveAvatar(false);
      await refreshProfile();

      toast.success(
        emailSent ? t('profileSavedEmailCheck') : t('profileSaved')
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('unknownError');
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const dirty =
    !!profile &&
    (fullName.trim() !== (profile.full_name ?? '') ||
      email.trim().toLowerCase() !== (profile.email ?? '').toLowerCase() ||
      phone.trim() !== phoneSaved ||
      title.trim() !== titleSaved ||
      pendingAvatar !== null ||
      removeAvatar);

  const joined = user?.created_at
    ? new Date(user.created_at).toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : '—';

  // The role comes from the typed `account_role` enum, not `profiles.role`:
  // that column is the legacy free-form one from migration 001 and nothing
  // writes it, so reading it here showed an em dash where the role belongs.
  const roleLabel = accountRole ? tRoles(accountRole) : '—';

  // The card shows the role you typed. With nothing typed it falls back to
  // the permission level, so the card is never blank and never shows an
  // em dash.
  const cardTitle = title.trim() || (accountRole ? tRoles(accountRole) : '');

  const copyUserId = async () => {
    if (!user?.id) return;
    try {
      await navigator.clipboard.writeText(user.id);
      toast.success(t('userIdCopied'));
    } catch {
      toast.error(t('userIdCopyFailed'));
    }
  };

  return (
    <SettingsPanel title={t('title')} description={t('description')}>
      {/* Left: everything you act on or read — the editable profile
          with the action that saves it, then the facts about the login
          and this device's notifications. The two groups under the form
          are read-only, so the Save button stays with the fields it
          actually saves. */}
      <div className="flex min-w-0 flex-col gap-6">
        <form onSubmit={onSubmit} className="flex min-w-0 flex-col">
          <SettingsGroup>
            <SettingsRow label={t('photo')} description={t('photoHint')}>
              <Avatar size="lg" className="size-12">
                {currentAvatar ? (
                  <AvatarImage
                    src={currentAvatar}
                    alt={fullName || t('avatarAlt')}
                  />
                ) : null}
                <AvatarFallback className="bg-primary-soft text-body-medium text-primary">
                  {initial}
                </AvatarFallback>
              </Avatar>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={onPickFile}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                disabled={saving}
              >
                <Upload className="size-4" />
                {currentAvatar ? t('changePhoto') : t('uploadPhoto')}
              </Button>
              {currentAvatar && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={onRemoveAvatar}
                  disabled={saving}
                >
                  <Trash2 className="size-4" />
                  {t('remove')}
                </Button>
              )}
            </SettingsRow>

            <SettingsRow label={t('displayName')} htmlFor="profile-full-name">
              <Input
                id="profile-full-name"
                className={SETTINGS_CONTROL}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder={t('fullNamePlaceholder')}
                maxLength={120}
                disabled={saving}
                required
              />
            </SettingsRow>

            <SettingsRow
              label={t('role')}
              htmlFor="profile-role"
              description={columns.title ? t('roleHint') : t('schemaPending')}
            >
              <Input
                id="profile-role"
                className={SETTINGS_CONTROL}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t('rolePlaceholder')}
                maxLength={80}
                disabled={saving || !columns.title}
              />
            </SettingsRow>

            <SettingsRow
              label={t('email')}
              htmlFor="profile-email"
              description={
                emailChangePending ? (
                  <span className="text-status-warning flex items-start gap-2">
                    <Mail className="mt-0.5 size-3.5 shrink-0" />
                    <span>
                      {t.rich('emailChangeHint', {
                        oldEmail: profile?.email || '',
                        newEmail: email,
                        bold: (chunks: React.ReactNode) => (
                          <strong>{chunks}</strong>
                        ),
                      })}
                    </span>
                  </span>
                ) : undefined
              }
            >
              <Input
                id="profile-email"
                type="email"
                className={SETTINGS_CONTROL}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={saving}
                required
              />
            </SettingsRow>

            <SettingsRow
              label={t('phone')}
              htmlFor="profile-phone"
              description={columns.phone ? t('phoneHint') : t('schemaPending')}
            >
              <Input
                id="profile-phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                className={SETTINGS_CONTROL}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+1 415 555 0123"
                maxLength={32}
                disabled={saving || !columns.phone}
              />
            </SettingsRow>

            <SettingsFooter>
              {profile ? (
                <Button type="submit" disabled={saving || !dirty}>
                  {saving ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      {t('saving')}
                    </>
                  ) : (
                    t('saveChanges')
                  )}
                </Button>
              ) : (
                <span className="text-body-2-regular text-text-secondary">
                  {t('loading')}
                </span>
              )}
            </SettingsFooter>
          </SettingsGroup>
        </form>

        <SettingsGroup label={t('accountDetails')}>
          <SettingsRow label={t('accessLevel')}>
            <span className="text-body-regular text-text-secondary">
              {roleLabel}
            </span>
          </SettingsRow>
          <SettingsRow label={t('joined')}>
            <span className="text-body-regular text-text-secondary">
              {joined}
            </span>
          </SettingsRow>
          <SettingsRow label={t('userId')}>
            <span className="text-body-2-regular text-text-secondary font-mono break-all">
              {user?.id ?? '—'}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={copyUserId}
              disabled={!user?.id}
              aria-label={t('copyUserId')}
            >
              <Copy className="size-4" />
            </Button>
          </SettingsRow>
        </SettingsGroup>

        <BrowserNotificationsCard />

        {/* Appearance used to be a section of its own. Its one control is
            a device preference, so it sits here with the rest of them. */}
        <SettingsGroup
          label={t('preference')}
          description={tAppearance('description')}
        >
          <ModePicker />
        </SettingsGroup>
      </div>

      {/* Right: the card is a live preview of what the form on the left
          is saving — it follows the name as you type and the photo as
          you stage one. */}
      <div className="flex min-w-0 flex-col gap-6">
        <ProfileCard
          avatarUrl={currentAvatar ?? ''}
          name={fullName.trim() || profile?.full_name || profile?.email || ''}
          title={cardTitle}
          theme={mode === 'dark' ? 'dark' : 'light'}
          radius={16}
          holo={0.5}
          glare={0.4}
          tiltStrength={10}
          parallax={8}
          showUserInfo={false}
        />
      </div>
    </SettingsPanel>
  );
}
