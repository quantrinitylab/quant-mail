/**
 * Mail icon set (lucide-react-native).
 * `src/shims.d.ts` only declares part of lucide's exports, so icons the mail screens need beyond that list
 * are read off the namespace here. All names below exist in lucide-react-native 0.460.
 */
import * as Lucide from 'lucide-react-native';

type IconComponent = any;
const L = Lucide as unknown as Record<string, IconComponent>;

export const FlagIcon: IconComponent = L.Flag;
export const PinIcon: IconComponent = L.Pin;
export const PinOffIcon: IconComponent = L.PinOff;
export const ReplyIcon: IconComponent = L.Reply;
export const ReplyAllIcon: IconComponent = L.ReplyAll;
export const ForwardIcon: IconComponent = L.Forward;
export const EllipsisIcon: IconComponent = L.Ellipsis;
export const ListFilterIcon: IconComponent = L.ListFilter;
export const MenuIcon: IconComponent = L.Menu;
export const MailOpenIcon: IconComponent = L.MailOpen;
export const FolderInputIcon: IconComponent = L.FolderInput;
export const AlarmClockIcon: IconComponent = L.AlarmClock;
export const BanIcon: IconComponent = L.Ban;
export const AtSignIcon: IconComponent = L.AtSign;
export const HistoryIcon: IconComponent = L.History;
export const ArrowUpDownIcon: IconComponent = L.ArrowUpDown;
