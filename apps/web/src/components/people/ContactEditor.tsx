'use client';

/** New / edit contact dialog: repeatable typed fields, photo upload, categories, birthday. */
import { Camera, Plus, Trash2, X } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import {
  CATEGORY_COLORS,
  createCategory,
  createContact,
  deleteContactPhoto,
  peopleErrorMessage,
  readPhotoDataUrl,
  updateContact,
  uploadContactPhoto,
  type Contact,
  type ContactAddress,
  type ContactEmail,
  type ContactInput,
  type ContactPhone,
  type PeopleCategory,
} from '@/lib/api-people';
import ContactAvatar from './ContactAvatar';
import { categoryClass } from './ContactDetail';
import Dialog from './Dialog';

interface ContactEditorProps {
  /** Existing contact to edit, or null for a new one. */
  contact: Contact | null;
  /** Values to prefill a new contact with (e.g. from a suggestion). */
  seed?: { displayName?: string; email?: string };
  categories: PeopleCategory[];
  onClose: () => void;
  onSaved: (contact: Contact) => void;
  onCategoriesChanged: () => void;
}

const EMAIL_TYPES: ContactEmail['type'][] = ['work', 'home', 'other'];
const PHONE_TYPES: ContactPhone['type'][] = ['mobile', 'work', 'home', 'other'];
const ADDRESS_TYPES: ContactAddress['type'][] = ['work', 'home', 'other'];

function label(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function trimmed(value: string): string {
  return value.trim();
}

export default function ContactEditor({
  contact,
  seed,
  categories,
  onClose,
  onSaved,
  onCategoriesChanged,
}: ContactEditorProps) {
  const editing = contact !== null;
  const [givenName, setGivenName] = useState(contact?.givenName ?? '');
  const [surname, setSurname] = useState(contact?.surname ?? '');
  const [displayName, setDisplayName] = useState(
    contact ? (contact.givenName || contact.surname ? '' : contact.displayName) : (seed?.displayName ?? ''),
  );
  const [nickname, setNickname] = useState(contact?.nickname ?? '');
  const [company, setCompany] = useState(contact?.company ?? '');
  const [jobTitle, setJobTitle] = useState(contact?.jobTitle ?? '');
  const [department, setDepartment] = useState(contact?.department ?? '');
  const [website, setWebsite] = useState(contact?.website ?? '');
  const [birthday, setBirthday] = useState(contact?.birthday ?? '');
  const [notes, setNotes] = useState(contact?.notes ?? '');
  const [emails, setEmails] = useState<ContactEmail[]>(
    contact?.emails.length
      ? contact.emails.map((entry) => ({ ...entry }))
      : [{ type: 'work', address: seed?.email ?? '' }],
  );
  const [phones, setPhones] = useState<ContactPhone[]>(
    contact?.phones.length ? contact.phones.map((entry) => ({ ...entry })) : [],
  );
  const [addresses, setAddresses] = useState<ContactAddress[]>(
    contact?.addresses.length ? contact.addresses.map((entry) => ({ ...entry })) : [],
  );
  const [selectedCategories, setSelectedCategories] = useState<string[]>(contact?.categories ?? []);
  const [localCategories, setLocalCategories] = useState<PeopleCategory[]>(categories);
  const [newCategory, setNewCategory] = useState('');
  const [newColor, setNewColor] = useState<string>('blue');
  const [addingCategory, setAddingCategory] = useState(false);
  /** undefined = unchanged, null = remove, string = new data URL. */
  const [photo, setPhoto] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const previewName =
    [givenName, surname].filter(Boolean).join(' ') || displayName || emails[0]?.address || 'New contact';
  const avatarContact = {
    id: contact?.id ?? 'new',
    hasPhoto: contact?.hasPhoto ?? false,
    updatedAt: contact?.updatedAt ?? '',
    displayName: previewName,
  };
  const showPhoto = photo === undefined ? undefined : photo;

  async function onPickPhoto(file: File | undefined) {
    if (!file) return;
    try {
      setPhoto(await readPhotoDataUrl(file));
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not use that photo.');
    }
  }

  async function onAddCategory() {
    const name = trimmed(newCategory);
    if (!name) return;
    if (name.length > 40) {
      setError('Category names can be up to 40 characters.');
      return;
    }
    try {
      if (!localCategories.some((entry) => entry.name.toLowerCase() === name.toLowerCase())) {
        await createCategory(name, newColor);
        setLocalCategories((current) => [...current, { name, color: newColor, count: 0 }]);
        onCategoriesChanged();
      }
      const canonical = localCategories.find((entry) => entry.name.toLowerCase() === name.toLowerCase())?.name ?? name;
      setSelectedCategories((current) => (current.includes(canonical) ? current : [...current, canonical]));
      setNewCategory('');
      setAddingCategory(false);
      setError(null);
    } catch (cause) {
      setError(peopleErrorMessage(cause));
    }
  }

  function toggleCategory(name: string) {
    setSelectedCategories((current) =>
      current.includes(name) ? current.filter((entry) => entry !== name) : [...current, name],
    );
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const cleanEmails = emails
      .map((entry) => ({ type: entry.type, address: trimmed(entry.address) }))
      .filter((entry) => entry.address);
    const badEmail = cleanEmails.find((entry) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(entry.address));
    if (badEmail) {
      setError(`"${badEmail.address}" is not a valid email address.`);
      return;
    }
    const cleanPhones = phones
      .map((entry) => ({ type: entry.type, number: trimmed(entry.number) }))
      .filter((entry) => entry.number);
    const cleanAddresses = addresses
      .map((entry) => {
        const next: ContactAddress = { type: entry.type };
        for (const key of ['street', 'city', 'region', 'postalCode', 'country'] as const) {
          const value = trimmed(entry[key] ?? '');
          if (value) next[key] = value;
        }
        return next;
      })
      .filter((entry) => Object.keys(entry).length > 1);
    if (birthday && !/^\d{4}-\d{2}-\d{2}$/.test(birthday)) {
      setError('Birthday must be a valid date.');
      return;
    }
    if (!givenName.trim() && !surname.trim() && !displayName.trim() && cleanEmails.length === 0 && cleanPhones.length === 0) {
      setError('Add a name, an email address or a phone number.');
      return;
    }

    const text = (value: string): string | undefined => {
      const next = trimmed(value);
      if (next) return next;
      return editing ? '' : undefined;
    };
    const input: ContactInput = {
      givenName: text(givenName),
      surname: text(surname),
      nickname: text(nickname),
      company: text(company),
      jobTitle: text(jobTitle),
      department: text(department),
      website: text(website),
      birthday: text(birthday),
      notes: text(notes),
      emails: cleanEmails,
      phones: cleanPhones,
      addresses: cleanAddresses,
      categories: selectedCategories,
    };
    const typedName = trimmed(displayName);
    if (typedName) input.displayName = typedName;
    for (const key of Object.keys(input) as (keyof ContactInput)[]) {
      if (input[key] === undefined) delete input[key];
    }

    setBusy(true);
    setError(null);
    try {
      const saved = contact ? await updateContact(contact.id, input) : await createContact(input);
      let result = saved;
      try {
        if (typeof photo === 'string') {
          await uploadContactPhoto(saved.id, photo);
          result = { ...saved, hasPhoto: true, updatedAt: new Date().toISOString() };
        } else if (photo === null && contact?.hasPhoto) {
          await deleteContactPhoto(saved.id);
          result = { ...saved, hasPhoto: false, updatedAt: new Date().toISOString() };
        }
      } catch (cause) {
        // The contact itself is saved; report the photo problem and keep the dialog open to retry.
        onSaved(saved);
        setError(`Contact saved, but the photo failed: ${peopleErrorMessage(cause)}`);
        setPhoto(undefined);
        setBusy(false);
        return;
      }
      onSaved(result);
    } catch (cause) {
      setError(peopleErrorMessage(cause));
      setBusy(false);
    }
  }

  function patchAt<T>(list: T[], index: number, patch: Partial<T>): T[] {
    return list.map((entry, position) => (position === index ? { ...entry, ...patch } : entry));
  }

  return (
    <Dialog
      title={editing ? 'Edit contact' : 'New contact'}
      onClose={onClose}
      wide
      dismissOnBackdrop={false}
      footer={
        <>
          <button type="button" className="qp-btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" form="qp-contact-form" className="qp-btn qp-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <form id="qp-contact-form" className="qp-form" onSubmit={onSubmit} noValidate>
        {error ? (
          <p className="qp-form-error" role="alert">
            {error}
          </p>
        ) : null}

        <div className="qp-photo-row">
          <ContactAvatar contact={avatarContact} size="xl" photoOverride={showPhoto} />
          <div className="qp-photo-actions">
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              hidden
              onChange={(event) => {
                void onPickPhoto(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
            <button type="button" className="qp-btn" onClick={() => fileRef.current?.click()}>
              <Camera size={15} /> {contact?.hasPhoto || typeof photo === 'string' ? 'Change photo' : 'Add photo'}
            </button>
            {(typeof photo === 'string' || (photo === undefined && contact?.hasPhoto)) ? (
              <button type="button" className="qp-btn" onClick={() => setPhoto(null)}>
                <Trash2 size={15} /> Remove
              </button>
            ) : null}
            <span className="qp-hint">PNG, JPEG or WebP, up to 512 KB.</span>
          </div>
        </div>

        <div className="qp-grid-2">
          <label className="qp-label">
            First name
            <input value={givenName} maxLength={100} onChange={(event) => setGivenName(event.target.value)} />
          </label>
          <label className="qp-label">
            Last name
            <input value={surname} maxLength={100} onChange={(event) => setSurname(event.target.value)} />
          </label>
          <label className="qp-label">
            Display name
            <input
              value={displayName}
              maxLength={200}
              placeholder="Optional"
              onChange={(event) => setDisplayName(event.target.value)}
            />
          </label>
          <label className="qp-label">
            Nickname
            <input value={nickname} maxLength={100} onChange={(event) => setNickname(event.target.value)} />
          </label>
        </div>

        <fieldset className="qp-repeat">
          <legend>Email</legend>
          {emails.map((entry, index) => (
            <div className="qp-repeat-row" key={`e${index}`}>
              <select
                aria-label="Email type"
                value={entry.type}
                onChange={(event) =>
                  setEmails(patchAt(emails, index, { type: event.target.value as ContactEmail['type'] }))
                }
              >
                {EMAIL_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {label(type)}
                  </option>
                ))}
              </select>
              <input
                type="email"
                aria-label="Email address"
                placeholder="name@example.com"
                value={entry.address}
                onChange={(event) => setEmails(patchAt(emails, index, { address: event.target.value }))}
              />
              <button
                type="button"
                className="qp-icon-btn"
                aria-label="Remove email"
                onClick={() => setEmails(emails.filter((_, position) => position !== index))}
              >
                <X size={15} />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="qp-add"
            onClick={() => setEmails([...emails, { type: 'work', address: '' }])}
          >
            <Plus size={14} /> Add email
          </button>
        </fieldset>

        <fieldset className="qp-repeat">
          <legend>Phone</legend>
          {phones.map((entry, index) => (
            <div className="qp-repeat-row" key={`p${index}`}>
              <select
                aria-label="Phone type"
                value={entry.type}
                onChange={(event) =>
                  setPhones(patchAt(phones, index, { type: event.target.value as ContactPhone['type'] }))
                }
              >
                {PHONE_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {label(type)}
                  </option>
                ))}
              </select>
              <input
                type="tel"
                aria-label="Phone number"
                value={entry.number}
                onChange={(event) => setPhones(patchAt(phones, index, { number: event.target.value }))}
              />
              <button
                type="button"
                className="qp-icon-btn"
                aria-label="Remove phone"
                onClick={() => setPhones(phones.filter((_, position) => position !== index))}
              >
                <X size={15} />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="qp-add"
            onClick={() => setPhones([...phones, { type: 'mobile', number: '' }])}
          >
            <Plus size={14} /> Add phone
          </button>
        </fieldset>

        <fieldset className="qp-repeat">
          <legend>Address</legend>
          {addresses.map((entry, index) => (
            <div className="qp-address" key={`a${index}`}>
              <div className="qp-repeat-row">
                <select
                  aria-label="Address type"
                  value={entry.type}
                  onChange={(event) =>
                    setAddresses(patchAt(addresses, index, { type: event.target.value as ContactAddress['type'] }))
                  }
                >
                  {ADDRESS_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {label(type)}
                    </option>
                  ))}
                </select>
                <input
                  aria-label="Street"
                  placeholder="Street"
                  value={entry.street ?? ''}
                  onChange={(event) => setAddresses(patchAt(addresses, index, { street: event.target.value }))}
                />
                <button
                  type="button"
                  className="qp-icon-btn"
                  aria-label="Remove address"
                  onClick={() => setAddresses(addresses.filter((_, position) => position !== index))}
                >
                  <X size={15} />
                </button>
              </div>
              <div className="qp-grid-2 qp-address-grid">
                <input
                  aria-label="City"
                  placeholder="City"
                  value={entry.city ?? ''}
                  onChange={(event) => setAddresses(patchAt(addresses, index, { city: event.target.value }))}
                />
                <input
                  aria-label="State or region"
                  placeholder="State / region"
                  value={entry.region ?? ''}
                  onChange={(event) => setAddresses(patchAt(addresses, index, { region: event.target.value }))}
                />
                <input
                  aria-label="Postal code"
                  placeholder="Postal code"
                  value={entry.postalCode ?? ''}
                  onChange={(event) => setAddresses(patchAt(addresses, index, { postalCode: event.target.value }))}
                />
                <input
                  aria-label="Country"
                  placeholder="Country"
                  value={entry.country ?? ''}
                  onChange={(event) => setAddresses(patchAt(addresses, index, { country: event.target.value }))}
                />
              </div>
            </div>
          ))}
          <button
            type="button"
            className="qp-add"
            onClick={() => setAddresses([...addresses, { type: 'home' }])}
          >
            <Plus size={14} /> Add address
          </button>
        </fieldset>

        <div className="qp-grid-2">
          <label className="qp-label">
            Company
            <input value={company} maxLength={200} onChange={(event) => setCompany(event.target.value)} />
          </label>
          <label className="qp-label">
            Job title
            <input value={jobTitle} maxLength={200} onChange={(event) => setJobTitle(event.target.value)} />
          </label>
          <label className="qp-label">
            Department
            <input value={department} maxLength={200} onChange={(event) => setDepartment(event.target.value)} />
          </label>
          <label className="qp-label">
            Website
            <input value={website} maxLength={300} onChange={(event) => setWebsite(event.target.value)} />
          </label>
          <label className="qp-label">
            Birthday
            <input type="date" value={birthday} onChange={(event) => setBirthday(event.target.value)} />
          </label>
        </div>

        <label className="qp-label">
          Notes
          <textarea rows={3} value={notes} maxLength={5000} onChange={(event) => setNotes(event.target.value)} />
        </label>

        <fieldset className="qp-repeat">
          <legend>Categories</legend>
          <div className="qp-chip-row">
            {localCategories.length === 0 && !addingCategory ? (
              <span className="qp-hint">No categories yet.</span>
            ) : null}
            {localCategories.map((entry) => {
              const on = selectedCategories.includes(entry.name);
              return (
                <button
                  type="button"
                  key={entry.name}
                  className={`qp-cat qp-cat-btn ${categoryClass(entry.color)}${on ? ' qp-on' : ''}`}
                  aria-pressed={on}
                  onClick={() => toggleCategory(entry.name)}
                >
                  <span className="qp-dot" aria-hidden="true" />
                  {entry.name}
                </button>
              );
            })}
          </div>
          {addingCategory ? (
            <div className="qp-repeat-row qp-newcat">
              <input
                aria-label="New category name"
                placeholder="Category name"
                value={newCategory}
                maxLength={40}
                onChange={(event) => setNewCategory(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void onAddCategory();
                  }
                }}
              />
              <div className="qp-swatches" role="radiogroup" aria-label="Category color">
                {CATEGORY_COLORS.map((color) => (
                  <button
                    type="button"
                    key={color}
                    role="radio"
                    aria-checked={newColor === color}
                    aria-label={color}
                    className={`qp-swatch ${categoryClass(color)}${newColor === color ? ' qp-on' : ''}`}
                    onClick={() => setNewColor(color)}
                  />
                ))}
              </div>
              <button type="button" className="qp-btn" onClick={() => void onAddCategory()}>
                Add
              </button>
            </div>
          ) : (
            <button type="button" className="qp-add" onClick={() => setAddingCategory(true)}>
              <Plus size={14} /> Add category
            </button>
          )}
        </fieldset>
      </form>
    </Dialog>
  );
}
