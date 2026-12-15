import { HugeiconsIcon, type HugeiconsIconProps, type IconSvgElement } from "@hugeicons/react";
import {
  Building2,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Zap,
  Star,
  Smile,
  SendHorizontal,
  Reply,
  Paperclip,
  MoreVertical,
  MailOpen,
  Filter,
  FileVideoIcon as FileVideo,
  FileText,
  FileImage,
  FileAudioIcon as FileAudio,
  Copy,
  CreditCard,
  KeyRound,
  CheckCheck,
  AlertCircle,
  Building02Icon,
  Link01Icon,
  CodeSquareIcon,
  Analytics01Icon,
  File01Icon,
  NewspaperIcon,
  Megaphone02Icon,
  UserMultiple02Icon,
  MailOpen01Icon,
  Task01Icon,
  CheckListIcon,
  DashboardCircleIcon,
  CalendarDays,
  Clock3,
  Check,
  ChevronDown,
  SearchX,
  Mail,
  Phone,
  PhoneOutgoing,
  PhoneIncoming,
  PhoneCall,
  MessageCircle,
  Pencil,
  Trash2,
  Download,
  ChevronRight,
  CircleAlert,
  FlaskConicalIcon,
  Grid3X3Icon as Grid3X3Glyph,
  GridViewIcon,
  HelpCircleIcon as HelpCircleGlyph,
  Info,
  Link2,
  LogOut,
  Menu,
  Moon,
  Plus,
  RotateCcw,
  Search,
  SquareLock02Icon,
  Settings,
  Settings01Icon,
  Sparkles,
  Sun,
  UserRound,
  Users,
  X,
  XCircle,
  ChartColumnIcon,
  CheckmarkCircle02Icon,
} from "@hugeicons/core-free-icons";

type InterfaceIconProps = Omit<HugeiconsIconProps, "icon">;

/**
 * Shared shell icon set (Plan 02 whole-frontend extraction). Glyphs and
 * names mirror the Lab icon set so Lab and production shells render
 * identically.
 */
function roundedIcon(icon: IconSvgElement, defaultStrokeWidth = 2) {
  return function RoundedIcon({
    size = 20,
    strokeWidth = defaultStrokeWidth,
    ...props
  }: InterfaceIconProps) {
    return (
      <HugeiconsIcon
        icon={icon}
        size={size}
        strokeWidth={strokeWidth}
        aria-hidden={props["aria-label"] || props["aria-labelledby"] ? undefined : true}
        {...props}
      />
    );
  };
}

export const ChevronDownIcon = roundedIcon(ChevronDown);
export const ChevronRightIcon = roundedIcon(ChevronRight);
export const MenuIcon = roundedIcon(Menu);
export const MoonIcon = roundedIcon(Moon);
export const SunIcon = roundedIcon(Sun);
export const SearchIcon = roundedIcon(Search);
export const BellIcon = roundedIcon(Bell);
export const CheckCircle2Icon = roundedIcon(CheckmarkCircle02Icon);
export const CircleAlertIcon = roundedIcon(CircleAlert);
export const XCircleIcon = roundedIcon(XCircle);
export const InfoIcon = roundedIcon(Info);
export const HelpCircleIcon = roundedIcon(HelpCircleGlyph);
export const LogOutIcon = roundedIcon(LogOut);
export const SettingsIcon = roundedIcon(Settings);
export const SparklesIcon = roundedIcon(Sparkles);
export const UserRoundIcon = roundedIcon(UserRound);
export const UsersIcon = roundedIcon(Users);
export const Building2Icon = roundedIcon(Building2);
export const CheckIcon = roundedIcon(Check);
export const PlusIcon = roundedIcon(Plus);
export const BarChart3Icon = roundedIcon(ChartColumnIcon);
export const Grid3X3Icon = roundedIcon(Grid3X3Glyph, 1.85);
export const RotateCcwIcon = roundedIcon(RotateCcw);
export const LabIcon = roundedIcon(FlaskConicalIcon);
export const CatalogIcon = roundedIcon(GridViewIcon);
export const SettingsNavIcon = roundedIcon(Settings01Icon);
export const ZapIcon = roundedIcon(Zap);
export const StarIcon = roundedIcon(Star);
export const SmileIcon = roundedIcon(Smile);
export const SendHorizontalIcon = roundedIcon(SendHorizontal);
export const ReplyIcon = roundedIcon(Reply);
export const PaperclipIcon = roundedIcon(Paperclip);
export const MoreVerticalIcon = roundedIcon(MoreVertical);
export const MailOpenIcon = roundedIcon(MailOpen);
export const FilterIcon = roundedIcon(Filter);
export const FileVideoIcon = roundedIcon(FileVideo);
export const FileTextIcon = roundedIcon(FileText);
export const FileImageIcon = roundedIcon(FileImage);
export const FileAudioIcon = roundedIcon(FileAudio);
export const CopyIcon = roundedIcon(Copy);
export const CreditCardIcon = roundedIcon(CreditCard);
export const KeyRoundIcon = roundedIcon(KeyRound);
export const CheckCheckIcon = roundedIcon(CheckCheck);
export const AlertCircleIcon = roundedIcon(AlertCircle);
export const XIcon = roundedIcon(X);
export const ClientsIcon = roundedIcon(Building02Icon);
export const ConnectionsIcon = roundedIcon(Link01Icon);
export const DevelopersIcon = roundedIcon(CodeSquareIcon);
export const AnalyticsIcon = roundedIcon(Analytics01Icon);
export const TemplatesIcon = roundedIcon(File01Icon);
export const ContentIcon = roundedIcon(NewspaperIcon);
export const CampaignsIcon = roundedIcon(Megaphone02Icon);
export const ContactsIcon = roundedIcon(UserMultiple02Icon);
export const TeamIcon = roundedIcon(UserMultiple02Icon);
export const InboxIcon = roundedIcon(MailOpen01Icon);
export const TasksIcon = roundedIcon(Task01Icon);
export const MyWorkIcon = roundedIcon(CheckListIcon);
export const OverviewIcon = roundedIcon(DashboardCircleIcon);
export const SearchXIcon = roundedIcon(SearchX);
export const MailIcon = roundedIcon(Mail);
export const PhoneIcon = roundedIcon(Phone);
export const ArrowRightIcon = roundedIcon(ArrowRight);
export const ArrowUpRightIcon = roundedIcon(ArrowUpRight);
export const PhoneOutgoingIcon = roundedIcon(PhoneOutgoing);
export const PhoneIncomingIcon = roundedIcon(PhoneIncoming);
export const PhoneCallIcon = roundedIcon(PhoneCall);
export const MessageCircleIcon = roundedIcon(MessageCircle);
export const PencilIcon = roundedIcon(Pencil);
export const Trash2Icon = roundedIcon(Trash2);
export const DownloadIcon = roundedIcon(Download);
export const CalendarDaysIcon = roundedIcon(CalendarDays);
export const ArrowLeftIcon = roundedIcon(ArrowLeft);
export const Link2Icon = roundedIcon(Link2);
export const Clock3Icon = roundedIcon(Clock3);
export const LockIcon = roundedIcon(SquareLock02Icon);

export function AppSwitcherGridIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor" className={className}>
      {[2.5, 8, 13.5].map((cy) =>
        [2.5, 8, 13.5].map((cx) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1.6" />),
      )}
    </svg>
  );
}
