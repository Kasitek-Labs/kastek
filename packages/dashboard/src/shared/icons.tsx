import { HugeiconsIcon, type HugeiconsIconProps, type IconSvgElement } from "@hugeicons/react";
import {
  AiChat02Icon,
  Analytics01Icon,
  BookOpen01Icon,
  Building02Icon,
  CalendarCheckIn01Icon,
  CalendarClockIcon,
  CheckListIcon,
  Calling02Icon,
  CodeSquareIcon,
  DashboardCircleIcon,
  DashboardSquare01Icon,
  File01Icon,
  FlaskConicalIcon,
  GridViewIcon,
  GlobeIcon,
  IdCardIcon,
  Link01Icon,
  MailOpen01Icon,
  Megaphone02Icon,
  NewspaperIcon,
  Plug01Icon,
  Robot01Icon,
  Settings01Icon,
  SparklesIcon,
  Task01Icon,
  UserGroupIcon,
  UserMultiple02Icon,
} from "@hugeicons/core-free-icons";

type InterfaceIconProps = Omit<HugeiconsIconProps, "icon">;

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

export const OverviewIcon = roundedIcon(DashboardCircleIcon);
export const AgentsIcon = roundedIcon(SparklesIcon);
export const InboxIcon = roundedIcon(MailOpen01Icon);
export const CallsIcon = roundedIcon(Calling02Icon);
export const ContactsIcon = roundedIcon(UserMultiple02Icon);
export const BookingsIcon = roundedIcon(CalendarCheckIn01Icon);
export const PostsIcon = roundedIcon(SparklesIcon);
export const ContentIcon = roundedIcon(NewspaperIcon);
export const AnalyticsIcon = roundedIcon(Analytics01Icon);
export const CampaignsIcon = roundedIcon(Megaphone02Icon);
export const TemplatesIcon = roundedIcon(File01Icon);
export const BusinessProfileIcon = roundedIcon(IdCardIcon);
export const WorkIcon = roundedIcon(Task01Icon);
export const TeamIcon = roundedIcon(UserMultiple02Icon);
export const PortalIcon = roundedIcon(GlobeIcon);
export const ClientsIcon = roundedIcon(Building02Icon);
export const LabIcon = roundedIcon(FlaskConicalIcon);
export const MyWorkIcon = roundedIcon(CheckListIcon);
export const CatalogIcon = roundedIcon(GridViewIcon);
export const DevelopersIcon = roundedIcon(CodeSquareIcon);
export const ConnectionsIcon = roundedIcon(Link01Icon);
export const AgentsOverviewIcon = roundedIcon(DashboardSquare01Icon);
export const AskAiIcon = roundedIcon(AiChat02Icon);
export const RobotIcon = roundedIcon(Robot01Icon);
export const CustomersIcon = roundedIcon(UserGroupIcon);
export const TasksIcon = roundedIcon(Task01Icon);
export const KnowledgeIcon = roundedIcon(BookOpen01Icon);
export const PlugIcon = roundedIcon(Plug01Icon);
export const SchedulesIcon = roundedIcon(CalendarClockIcon);
export const SettingsNavIcon = roundedIcon(Settings01Icon);

// Screen icons — lucide-compatible names, rendered through the shared Hugeicons set.
import {
  Plus as PlusGlyph,
  Check as CheckGlyph,
  Sparkles as SparklesGlyph,
  MessageCircle as MessageCircleGlyph,
  SearchX as SearchXGlyph,
  CalendarDays as CalendarDaysGlyph,
  Send as SendGlyph,
  Trash2 as Trash2Glyph,
  ArrowRight as ArrowRightGlyph,
  Search as SearchGlyph,
  Users as UsersGlyph,
  ChevronDown as ChevronDownGlyph,
  Download as DownloadGlyph,
  ChevronRight as ChevronRightGlyph,
  AlertTriangle as AlertTriangleGlyph,
  Copy as CopyGlyph,
  Megaphone as MegaphoneGlyph,
  FileText as FileTextGlyph,
  Play as PlayGlyph,
  RotateCcw as RotateCcwGlyph,
  Mail as MailGlyph,
  Bot as BotGlyph,
  ArrowUpRight as ArrowUpRightGlyph,
  Clock3 as Clock3Glyph,
  ChevronLeft as ChevronLeftGlyph,
  Pause as PauseGlyph,
  Pencil as PencilGlyph,
  Image as ImageGlyph,
  ArrowLeft as ArrowLeftGlyph,
  ShieldCheck as ShieldCheckGlyph,
  Building2 as Building2Glyph,
  Settings as SettingsGlyph,
  Phone as PhoneGlyph,
  CheckCheck as CheckCheckGlyph,
  MessageSquare as MessageSquareGlyph,
  Moon as MoonGlyph,
  Layers as LayersGlyph,
  RefreshCw as RefreshCwGlyph,
  SendHorizontal as SendHorizontalGlyph,
  X as XGlyph,
  MoreVertical as MoreVerticalGlyph,
  Video as VideoGlyph,
  Cable as CableGlyph,
  CircleAlert as CircleAlertGlyph,
  Tag as TagGlyph,
  BookOpen as BookOpenGlyph,
  Star as StarGlyph,
  Sun as SunGlyph,
  Circle as CircleGlyph,
  TrendingUp as TrendingUpGlyph,
  CalendarCheck as CalendarCheckGlyph,
  PhoneCall as PhoneCallGlyph,
  PhoneIncoming as PhoneIncomingGlyph,
  PhoneOutgoing as PhoneOutgoingGlyph,
  Eye as EyeGlyph,
  UserMinus as UserMinusGlyph,
  MoreHorizontal as MoreHorizontalGlyph,
  CreditCard as CreditCardGlyph,
  Facebook as FacebookGlyph,
  Instagram as InstagramGlyph,
  Music2 as Music2Glyph,
  PlugZap as PlugZapGlyph,
  UserCheck as UserCheckGlyph,
  UserX as UserXGlyph,
  ImageIcon as ImageIconGlyph,
  Upload as UploadGlyph,
  KeyRound as KeyRoundGlyph,
  LifeBuoy as LifeBuoyGlyph,
  Terminal as TerminalGlyph,
  Webhook as WebhookGlyph,
  AlertCircle as AlertCircleGlyph,
  FileImage as FileImageGlyph,
  Filter as FilterGlyph,
  MailOpen as MailOpenGlyph,
  Paperclip as PaperclipGlyph,
  Reply as ReplyGlyph,
  Smile as SmileGlyph,
  Zap as ZapGlyph,
  Heart as HeartGlyph,
  UserPlus as UserPlusGlyph,
  EyeOff as EyeOffGlyph,
  FlaskConical as FlaskConicalGlyph,
  Inbox as InboxGlyph,
  LayoutDashboard as LayoutDashboardGlyph,
  Target as TargetGlyph,
  CalendarRange as CalendarRangeGlyph,
  Columns3 as Columns3Glyph,
  List as ListGlyph,
  ShieldAlert as ShieldAlertGlyph,
  Globe as GlobeGlyph,
  Link2 as Link2Glyph,
  LogOut as LogOutGlyph,
  UserRound as UserRoundGlyph,
  Bell as BellGlyph,
  Info as InfoGlyph,
  XCircle as XCircleGlyph,
  Menu as MenuGlyph,
  SquareLock02Icon as LockGlyph,
  BlueskyIcon as BlueskyGlyph,
  NewTwitterIcon as XBrandGlyph,
  ThreadsIcon as ThreadsGlyph,
  LinkedinIcon as LinkedinGlyph,
  YoutubeIcon as YoutubeGlyph,
  PinterestIcon as PinterestGlyph,
  TelegramIcon as TelegramGlyph,
  CheckmarkCircle02Icon as CheckCircle2Glyph,
  Grid3X3Icon as Grid3X3Glyph,
  BanIcon as BanGlyph,
  CodeIcon as Code2Glyph,
  FileAudioIcon as FileAudioGlyph,
  FileVideoIcon as FileVideoGlyph,
  HelpCircleIcon as HelpCircleGlyph,
  ChartColumnIcon as BarChart3Glyph,
  ArrowDownLeft as ArrowDownLeftGlyph,
  Mic as MicGlyph,
  PhoneMissed as PhoneMissedGlyph,
} from "@hugeicons/core-free-icons";

export const Plus = roundedIcon(PlusGlyph);
export const Check = roundedIcon(CheckGlyph);
export const Sparkles = roundedIcon(SparklesGlyph);
export const MessageCircle = roundedIcon(MessageCircleGlyph);
export const SearchX = roundedIcon(SearchXGlyph);
export const CalendarDays = roundedIcon(CalendarDaysGlyph, 1.9);
export const Send = roundedIcon(SendGlyph);
export const Trash2 = roundedIcon(Trash2Glyph);
export const ArrowRight = roundedIcon(ArrowRightGlyph);
export const Search = roundedIcon(SearchGlyph);
export const Users = roundedIcon(UsersGlyph);
export const ChevronDown = roundedIcon(ChevronDownGlyph);
export const Download = roundedIcon(DownloadGlyph);
export const ChevronRight = roundedIcon(ChevronRightGlyph);
export const AlertTriangle = roundedIcon(AlertTriangleGlyph);
export const Copy = roundedIcon(CopyGlyph);
export const Megaphone = roundedIcon(MegaphoneGlyph);
export const FileText = roundedIcon(FileTextGlyph);
export const Play = roundedIcon(PlayGlyph);
export const RotateCcw = roundedIcon(RotateCcwGlyph);
export const Mail = roundedIcon(MailGlyph);
export const Bot = roundedIcon(BotGlyph);
export const ArrowUpRight = roundedIcon(ArrowUpRightGlyph);
export const Clock3 = roundedIcon(Clock3Glyph);
export const ChevronLeft = roundedIcon(ChevronLeftGlyph);
export const Pause = roundedIcon(PauseGlyph);
export const Pencil = roundedIcon(PencilGlyph);
export const Image = roundedIcon(ImageGlyph);
export const ArrowLeft = roundedIcon(ArrowLeftGlyph);
export const ShieldCheck = roundedIcon(ShieldCheckGlyph);
export const Building2 = roundedIcon(Building2Glyph);
export const Settings = roundedIcon(SettingsGlyph);
export const Phone = roundedIcon(PhoneGlyph);
export const CheckCheck = roundedIcon(CheckCheckGlyph);
export const MessageSquare = roundedIcon(MessageSquareGlyph);
export const Moon = roundedIcon(MoonGlyph);
export const Layers = roundedIcon(LayersGlyph);
export const RefreshCw = roundedIcon(RefreshCwGlyph);
export const SendHorizontal = roundedIcon(SendHorizontalGlyph);
export const X = roundedIcon(XGlyph);
export const MoreVertical = roundedIcon(MoreVerticalGlyph);
export const Video = roundedIcon(VideoGlyph);
export const Cable = roundedIcon(CableGlyph);
export const CircleAlert = roundedIcon(CircleAlertGlyph);
export const Tag = roundedIcon(TagGlyph);
export const BookOpen = roundedIcon(BookOpenGlyph);
export const Star = roundedIcon(StarGlyph);
export const Sun = roundedIcon(SunGlyph);
export const Circle = roundedIcon(CircleGlyph);
export const TrendingUp = roundedIcon(TrendingUpGlyph);
export const CalendarCheck = roundedIcon(CalendarCheckGlyph);
export const PhoneCall = roundedIcon(PhoneCallGlyph);
export const PhoneIncoming = roundedIcon(PhoneIncomingGlyph);
export const PhoneOutgoing = roundedIcon(PhoneOutgoingGlyph);
export const Eye = roundedIcon(EyeGlyph);
export const UserMinus = roundedIcon(UserMinusGlyph);
export const MoreHorizontal = roundedIcon(MoreHorizontalGlyph);
export const CreditCard = roundedIcon(CreditCardGlyph);
export const Facebook = roundedIcon(FacebookGlyph);
export const Instagram = roundedIcon(InstagramGlyph);
export const Music2 = roundedIcon(Music2Glyph);
export const PlugZap = roundedIcon(PlugZapGlyph);
export const UserCheck = roundedIcon(UserCheckGlyph);
export const UserX = roundedIcon(UserXGlyph);
export const ImageIcon = roundedIcon(ImageIconGlyph);
export const Upload = roundedIcon(UploadGlyph);
export const KeyRound = roundedIcon(KeyRoundGlyph);
export const LifeBuoy = roundedIcon(LifeBuoyGlyph, 1.8);
export const Terminal = roundedIcon(TerminalGlyph);
export const Webhook = roundedIcon(WebhookGlyph);
export const AlertCircle = roundedIcon(AlertCircleGlyph);
export const FileImage = roundedIcon(FileImageGlyph);
export const Filter = roundedIcon(FilterGlyph);
export const MailOpen = roundedIcon(MailOpenGlyph);
export const Paperclip = roundedIcon(PaperclipGlyph);
export const Reply = roundedIcon(ReplyGlyph);
export const Smile = roundedIcon(SmileGlyph);
export const Zap = roundedIcon(ZapGlyph);
export const Heart = roundedIcon(HeartGlyph);
export const UserPlus = roundedIcon(UserPlusGlyph);
export const EyeOff = roundedIcon(EyeOffGlyph);
export const FlaskConical = roundedIcon(FlaskConicalGlyph);
export const Inbox = roundedIcon(InboxGlyph);
export const LayoutDashboard = roundedIcon(LayoutDashboardGlyph, 1.9);
export const Target = roundedIcon(TargetGlyph);
export const CalendarRange = roundedIcon(CalendarRangeGlyph);
export const Columns3 = roundedIcon(Columns3Glyph);
export const List = roundedIcon(ListGlyph, 1.85);
export const ShieldAlert = roundedIcon(ShieldAlertGlyph);
export const Globe = roundedIcon(GlobeGlyph);
export const Link2 = roundedIcon(Link2Glyph);
export const LogOut = roundedIcon(LogOutGlyph);
export const UserRound = roundedIcon(UserRoundGlyph);
export const Bell = roundedIcon(BellGlyph);
export const Info = roundedIcon(InfoGlyph);
export const XCircle = roundedIcon(XCircleGlyph);
export const Menu = roundedIcon(MenuGlyph);
export const Lock = roundedIcon(LockGlyph);
export const ThreadsBrand = roundedIcon(ThreadsGlyph, 1.7);
export const XBrand = roundedIcon(XBrandGlyph, 1.7);
export const BlueskyBrand = roundedIcon(BlueskyGlyph, 1.7);
export const LinkedinBrand = roundedIcon(LinkedinGlyph, 1.7);
export const YoutubeBrand = roundedIcon(YoutubeGlyph, 1.7);
export const PinterestBrand = roundedIcon(PinterestGlyph, 1.7);
export const TelegramBrand = roundedIcon(TelegramGlyph, 1.7);
export const CheckCircle2 = roundedIcon(CheckCircle2Glyph);
export const Grid3X3 = roundedIcon(Grid3X3Glyph, 1.85);
export const Ban = roundedIcon(BanGlyph);
export const Code2 = roundedIcon(Code2Glyph);
export const FileAudio = roundedIcon(FileAudioGlyph);
export const FileVideo = roundedIcon(FileVideoGlyph);
export const HelpCircle = roundedIcon(HelpCircleGlyph);
export const BarChart3 = roundedIcon(BarChart3Glyph);

export const ArrowDownLeft = roundedIcon(ArrowDownLeftGlyph);
export const Mic = roundedIcon(MicGlyph);
export const PhoneMissed = roundedIcon(PhoneMissedGlyph);

export function AppSwitcherGridIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor" className={className}>
      {[2.5, 8, 13.5].map((cy) =>
        [2.5, 8, 13.5].map((cx) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1.6" />),
      )}
    </svg>
  );
}
