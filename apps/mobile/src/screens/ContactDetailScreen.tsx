/**
 * QuantMail Mobile - Contact card: big avatar, quick actions, details, favorite, edit, delete.
 * Contract: $TEMP/kilo/qm-engines-contract.md.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { makeStyles, useTheme } from '../theme/ThemeProvider';
import { openExternalUrl } from '../lib/mail-utils';
import { Contact, deleteContact, getContact, onPeopleChanged, updateContact } from '../lib/api-people';
import { Avatar } from '../components/people/Avatar';
import { HeaderBar, HeaderIconButton, StateView, errorText } from '../components/calendar/common';
import {
  IconBriefcase,
  IconBuilding,
  IconCake,
  IconEdit,
  IconGlobe,
  IconMail,
  IconNote,
  IconPhone,
  IconPin,
  IconStar,
  IconTag,
  IconTrash,
} from '../components/calendar/icons';
import { MONTHS, calendarColorHex } from '../components/calendar/dates';

const TYPE_LABEL: Record<string, string> = { work: 'Work', home: 'Home', mobile: 'Mobile', other: 'Other' };

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.background },
  scroll: { paddingBottom: 48 },
  hero: { alignItems: 'center', paddingTop: 16, paddingBottom: 12 },
  name: { color: c.text, fontSize: 24, fontWeight: '700', marginTop: 12, textAlign: 'center', paddingHorizontal: 24 },
  job: { color: c.textSecondary, fontSize: 15, marginTop: 4, textAlign: 'center', paddingHorizontal: 24 },
  actions: { flexDirection: 'row', justifyContent: 'center', paddingVertical: 12 },
  action: { alignItems: 'center', marginHorizontal: 14, width: 64 },
  actionCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: c.accentSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionLabel: { color: c.text, fontSize: 12, marginTop: 6 },
  section: { borderTopWidth: 1, borderTopColor: c.borderSubtle, paddingVertical: 4 },
  row: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 16, paddingVertical: 10 },
  rowIcon: { width: 36, paddingTop: 2 },
  rowBody: { flex: 1 },
  value: { color: c.text, fontSize: 16 },
  link: { color: c.accent, fontSize: 16 },
  label: { color: c.textSecondary, fontSize: 13, marginTop: 2 },
  catWrap: { flexDirection: 'row', flexWrap: 'wrap' },
  cat: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: c.surface,
    marginRight: 6,
    marginBottom: 6,
  },
  catDot: { width: 8, height: 8, borderRadius: 4, marginRight: 6 },
  catText: { color: c.text, fontSize: 13 },
  error: { color: c.danger, fontSize: 14, paddingHorizontal: 16, paddingTop: 10, textAlign: 'center' },
}));

function formatBirthday(value: string): string {
  const m = /^(\d{4}|-{2})-?(\d{2})-(\d{2})$/.exec(value);
  if (!m) return value;
  const month = MONTHS[Number(m[2]) - 1];
  if (!month) return value;
  return /^\d{4}$/.test(m[1]!) ? `${month} ${Number(m[3])}, ${m[1]}` : `${month} ${Number(m[3])}`;
}

function formatAddress(a: Contact['addresses'][number]): string {
  return [a.street, [a.city, a.region].filter(Boolean).join(', '), a.postalCode, a.country]
    .filter((part) => !!part && String(part).trim())
    .join('\n');
}

export function ContactDetailScreen(props: { navigation?: any; route?: any }): React.ReactElement {
  const styles = useStyles();
  const { colors } = useTheme();
  const navigation = props.navigation;
  const contactId: string | undefined = props.route?.params?.contactId;

  const [contact, setContact] = useState<Contact | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(
    async (initial: boolean) => {
      if (!contactId) {
        setError('This contact could not be found.');
        setLoading(false);
        return;
      }
      if (initial) setLoading(true);
      try {
        setContact(await getContact(contactId));
        setError(null);
      } catch (e) {
        setError(errorText(e));
      } finally {
        setLoading(false);
      }
    },
    [contactId]
  );

  useEffect(() => {
    void load(true);
  }, [load]);
  useEffect(() => onPeopleChanged(() => void load(false)), [load]);

  const goBack = () => navigation?.goBack?.();

  const toggleFavorite = async () => {
    if (!contact) return;
    const next = !contact.favorite;
    setContact({ ...contact, favorite: next });
    setActionError(null);
    try {
      await updateContact(contact.id, { favorite: next });
    } catch (e) {
      setContact({ ...contact, favorite: !next });
      setActionError(errorText(e));
    }
  };

  const onDelete = () => {
    if (!contact) return;
    Alert.alert('Delete contact', `${contact.displayName || 'This contact'} will be removed from People.`, [
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteContact(contact.id);
            goBack();
          } catch (e) {
            setActionError(errorText(e));
          }
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const email = (address: string) => navigation?.navigate('Compose', { to: [address] });
  const call = async (number: string) => {
    const ok = await openExternalUrl(`tel:${number.replace(/[^\d+*#,;]/g, '')}`);
    if (!ok) setActionError('Calling is not available on this device.');
  };

  const header = (
    <HeaderBar
      onBack={goBack}
      right={
        contact ? (
          <>
            <HeaderIconButton label={contact.favorite ? 'Remove from favorites' : 'Add to favorites'} onPress={() => void toggleFavorite()}>
              <IconStar
                size={22}
                color={contact.favorite ? colors.warning : colors.text}
                fill={contact.favorite ? colors.warning : 'none'}
              />
            </HeaderIconButton>
            <HeaderIconButton label="Edit contact" onPress={() => navigation?.navigate('ContactEditor', { contactId: contact.id })}>
              <IconEdit size={20} color={colors.text} />
            </HeaderIconButton>
            <HeaderIconButton label="Delete contact" onPress={onDelete}>
              <IconTrash size={20} color={colors.danger} />
            </HeaderIconButton>
          </>
        ) : undefined
      }
    >
      <View style={{ flex: 1 }} />
    </HeaderBar>
  );

  if (loading || error || !contact) {
    return (
      <View style={styles.root}>
        {header}
        <StateView loading={loading} error={error} onRetry={() => void load(true)} />
      </View>
    );
  }

  const primaryEmail = contact.emails[0]?.address;
  const primaryPhone = contact.phones[0]?.number;
  const job = [contact.jobTitle, contact.department].filter(Boolean).join(', ');

  return (
    <View style={styles.root}>
      {header}
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.hero}>
          <Avatar
            name={contact.displayName}
            seed={primaryEmail || contact.id}
            size={96}
            contactId={contact.id}
            hasPhoto={contact.hasPhoto}
            version={contact.updatedAt}
            initials={contact.initials}
          />
          <Text style={styles.name}>{contact.displayName || primaryEmail || '(No name)'}</Text>
          {job || contact.company ? (
            <Text style={styles.job}>{[job, contact.company].filter(Boolean).join(' - ')}</Text>
          ) : null}
        </View>

        <View style={styles.actions}>
          <TouchableOpacity
            style={[styles.action, !primaryEmail ? { opacity: 0.4 } : null]}
            disabled={!primaryEmail}
            onPress={() => primaryEmail && email(primaryEmail)}
            accessibilityLabel="Email"
          >
            <View style={styles.actionCircle}>
              <IconMail size={22} color={colors.accent} />
            </View>
            <Text style={styles.actionLabel}>Email</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.action, !primaryPhone ? { opacity: 0.4 } : null]}
            disabled={!primaryPhone}
            onPress={() => primaryPhone && void call(primaryPhone)}
            accessibilityLabel="Call"
          >
            <View style={styles.actionCircle}>
              <IconPhone size={22} color={colors.accent} />
            </View>
            <Text style={styles.actionLabel}>Call</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.action} onPress={() => void toggleFavorite()} accessibilityLabel="Favorite">
            <View style={styles.actionCircle}>
              <IconStar size={22} color={colors.accent} fill={contact.favorite ? colors.accent : 'none'} />
            </View>
            <Text style={styles.actionLabel}>{contact.favorite ? 'Favorite' : 'Favorite'}</Text>
          </TouchableOpacity>
        </View>

        {actionError ? <Text style={styles.error}>{actionError}</Text> : null}

        {contact.emails.length > 0 ? (
          <View style={styles.section}>
            {contact.emails.map((e, i) => (
              <TouchableOpacity key={`${e.address}-${i}`} style={styles.row} onPress={() => email(e.address)} accessibilityLabel={`Email ${e.address}`}>
                <View style={styles.rowIcon}>{i === 0 ? <IconMail size={20} color={colors.muted} /> : null}</View>
                <View style={styles.rowBody}>
                  <Text style={styles.link}>{e.address}</Text>
                  <Text style={styles.label}>{TYPE_LABEL[e.type] ?? 'Other'}</Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}

        {contact.phones.length > 0 ? (
          <View style={styles.section}>
            {contact.phones.map((p, i) => (
              <TouchableOpacity key={`${p.number}-${i}`} style={styles.row} onPress={() => void call(p.number)} accessibilityLabel={`Call ${p.number}`}>
                <View style={styles.rowIcon}>{i === 0 ? <IconPhone size={20} color={colors.muted} /> : null}</View>
                <View style={styles.rowBody}>
                  <Text style={styles.link}>{p.number}</Text>
                  <Text style={styles.label}>{TYPE_LABEL[p.type] ?? 'Other'}</Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}

        {contact.company || job ? (
          <View style={styles.section}>
            {contact.company ? (
              <View style={styles.row}>
                <View style={styles.rowIcon}>
                  <IconBuilding size={20} color={colors.muted} />
                </View>
                <View style={styles.rowBody}>
                  <Text style={styles.value}>{contact.company}</Text>
                  <Text style={styles.label}>Company</Text>
                </View>
              </View>
            ) : null}
            {job ? (
              <View style={styles.row}>
                <View style={styles.rowIcon}>
                  <IconBriefcase size={20} color={colors.muted} />
                </View>
                <View style={styles.rowBody}>
                  <Text style={styles.value}>{job}</Text>
                  <Text style={styles.label}>Job title</Text>
                </View>
              </View>
            ) : null}
          </View>
        ) : null}

        {contact.addresses.filter((a) => formatAddress(a)).length > 0 ? (
          <View style={styles.section}>
            {contact.addresses
              .filter((a) => formatAddress(a))
              .map((a, i) => (
                <View key={i} style={styles.row}>
                  <View style={styles.rowIcon}>{i === 0 ? <IconPin size={20} color={colors.muted} /> : null}</View>
                  <View style={styles.rowBody}>
                    <Text style={styles.value}>{formatAddress(a)}</Text>
                    <Text style={styles.label}>{TYPE_LABEL[a.type] ?? 'Other'}</Text>
                  </View>
                </View>
              ))}
          </View>
        ) : null}

        {contact.birthday || contact.website ? (
          <View style={styles.section}>
            {contact.birthday ? (
              <View style={styles.row}>
                <View style={styles.rowIcon}>
                  <IconCake size={20} color={colors.muted} />
                </View>
                <View style={styles.rowBody}>
                  <Text style={styles.value}>{formatBirthday(contact.birthday)}</Text>
                  <Text style={styles.label}>Birthday</Text>
                </View>
              </View>
            ) : null}
            {contact.website ? (
              <TouchableOpacity
                style={styles.row}
                onPress={() => {
                  const url = /^https?:\/\//i.test(contact.website!) ? contact.website! : `https://${contact.website}`;
                  void openExternalUrl(url);
                }}
                accessibilityLabel="Open website"
              >
                <View style={styles.rowIcon}>
                  <IconGlobe size={20} color={colors.muted} />
                </View>
                <View style={styles.rowBody}>
                  <Text style={styles.link}>{contact.website}</Text>
                  <Text style={styles.label}>Website</Text>
                </View>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        {contact.categories.length > 0 ? (
          <View style={styles.section}>
            <View style={styles.row}>
              <View style={styles.rowIcon}>
                <IconTag size={20} color={colors.muted} />
              </View>
              <View style={[styles.rowBody, styles.catWrap]}>
                {contact.categories.map((name) => (
                  <View key={name} style={styles.cat}>
                    <View style={[styles.catDot, { backgroundColor: calendarColorHex(undefined) }]} />
                    <Text style={styles.catText}>{name}</Text>
                  </View>
                ))}
              </View>
            </View>
          </View>
        ) : null}

        {contact.notes ? (
          <View style={styles.section}>
            <View style={styles.row}>
              <View style={styles.rowIcon}>
                <IconNote size={20} color={colors.muted} />
              </View>
              <View style={styles.rowBody}>
                <Text style={styles.value}>{contact.notes}</Text>
                <Text style={styles.label}>Notes</Text>
              </View>
            </View>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

export default ContactDetailScreen;
