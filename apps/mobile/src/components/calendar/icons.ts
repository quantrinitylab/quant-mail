/**
 * Icon set for the Calendar / People / Files screens. The shared `lucide-react-native` shim only
 * declares a subset of the library, so icons are resolved by name at runtime with a safe fallback.
 */

import * as Lucide from 'lucide-react-native';

const library = Lucide as unknown as Record<string, any>;

function pick(name: string): any {
  return library[name] ?? library.Circle ?? (() => null);
}

export const IconPlus = pick('Plus');
export const IconX = pick('X');
export const IconCheck = pick('Check');
export const IconBack = pick('ChevronLeft');
export const IconNext = pick('ChevronRight');
export const IconDown = pick('ChevronDown');
export const IconUp = pick('ChevronUp');
export const IconSearch = pick('Search');
export const IconStar = pick('Star');
export const IconPhone = pick('Phone');
export const IconMail = pick('Mail');
export const IconEdit = pick('Pencil');
export const IconTrash = pick('Trash2');
export const IconVideo = pick('Video');
export const IconPin = pick('MapPin');
export const IconClock = pick('Clock');
export const IconUsers = pick('Users');
export const IconUser = pick('User');
export const IconUserPlus = pick('UserPlus');
export const IconFile = pick('File');
export const IconFileText = pick('FileText');
export const IconImage = pick('Image');
export const IconSheet = pick('FileSpreadsheet');
export const IconArchive = pick('FileArchive');
export const IconSlides = pick('Presentation');
export const IconCalendar = pick('Calendar');
export const IconCalendarDays = pick('CalendarDays');
export const IconColumns = pick('Columns3');
export const IconList = pick('List');
export const IconRepeat = pick('Repeat');
export const IconBell = pick('Bell');
export const IconExternal = pick('ExternalLink');
export const IconFilter = pick('Filter');
export const IconText = pick('AlignLeft');
export const IconTag = pick('Tag');
export const IconCake = pick('Cake');
export const IconBuilding = pick('Building2');
export const IconRefresh = pick('RefreshCw');
export const IconAlert = pick('CircleAlert');
export const IconPaperclip = pick('Paperclip');
export const IconLayers = pick('Layers');
export const IconGlobe = pick('Globe');
export const IconBriefcase = pick('Briefcase');
export const IconNote = pick('StickyNote');
export const IconCircleX = pick('CircleX');
export const IconCircleCheck = pick('CircleCheck');
export const IconHelp = pick('CircleHelp');
export const IconCamera = pick('Camera');
