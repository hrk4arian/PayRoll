import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calendar,
  Camera,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  History,
  IndianRupee,
  Keyboard,
  KeyRound,
  Landmark,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Paperclip,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  Upload,
  User,
  UserCog,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  activateCompany,
  createEmployee,
  deleteEmployee,
  deleteEmployeeAttachment,
  deleteEmployeePhoto,
  fetchCompanies,
  fetchEmployeeAttachments,
  fetchEmployeeDetail,
  fetchEmployeeMeta,
  fetchEmployees,
  fetchItems,
  fetchNextEmployeeCode,
  fetchPfBank,
  getEmployeeAttachmentUrl,
  getEmployeePhotoUrl,
  checkExistingSalaryImport,
  importSalaryPdf,
  parseSalaryPdf,
  updateEmployee,
  updatePfBank,
  uploadEmployeeAttachment,
  uploadEmployeePhoto,
  clearAuthToken,
  fetchCurrentUser,
  getAuthToken,
} from './api/payrollApi';
import AttachmentPreviewModal from './components/AttachmentPreviewModal';
import ChangeCredentialsModal from './components/ChangeCredentialsModal';
import CompanyProfileModal from './components/CompanyProfileModal';
import ContractItemsModal from './components/ContractItemsModal';
import DailyAttendanceView from './components/DailyAttendanceView';
import DateMaskInput, { isoToDisplayDate } from './components/DateMaskInput';
import EpfForm19Modal from './components/EpfForm19Modal';
import GujaratiKeyboardPopover from './components/GujaratiKeyboardPopover';
import LoginView from './components/LoginView';
import UserManagementModal from './components/UserManagementModal';
import {
  KEYBOARD_HIGHLIGHT_ROW_CLASS,
  useKeyboardListNavigation,
} from './hooks/useKeyboardListNavigation';
import ItemJobRateView from './components/ItemJobRateView';
import PayrollHistoryGrid from './components/PayrollHistoryGrid';
import SalaryDetailsView from './components/SalaryDetailsView';
import SalaryPdfImportModal from './components/SalaryPdfImportModal';
import SalarySheetImportModal from './components/SalarySheetImportModal';
import SalarySlipPrintView from './components/SalarySlipPrintView';
import StatutoryReportModal from './components/StatutoryReportModal';
import WageRegisterPrintView from './components/WageRegisterPrintView';
import {
  transliterateInlineGujarati,
  transliterateToGujarati,
} from './utils/gujaratiTransliterate';

const BLOOD_GROUPS = ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const SALARY_TYPES = ['FIXED', 'MONTHLY', 'DAILY WAGES'];
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const ALLOWED_ATTACHMENT_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
const DOC_TYPE_PRESETS = ['ESIC', 'PF', 'Bank Document', 'ID Proof', 'Other'];

function resolveAttachmentLdgno(item, fallbackLdgno) {
  const candidates = [item?.ldgno, item?.employee_id, fallbackLdgno];
  for (const candidate of candidates) {
    if (candidate !== null && candidate !== undefined && candidate !== '') {
      const num = Number(candidate);
      if (Number.isInteger(num) && num > 0) return num;
    }
  }
  return null;
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function formatFileSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function getInitials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'EM';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

const FIELD_TAB_MAP = {
  empname: 'profile',
  age: 'profile',
  birthdate: 'profile',
  salarytype: 'salary',
  salaryamt: 'salary',
  rate: 'salary',
  loaninst: 'salary',
  bankaccno: 'salary',
  wagelimitforpf: 'statutory',
};

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function toNum(v) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

function fmtNum(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n === 0) return '0';
  return Number.isInteger(n) ? String(n) : String(round2(n));
}

function fmtCurrency(val) {
  const n = Number(val) || 0;
  return n.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function createEmptyForm(stdLoan = 300, uniqid = '') {
  return {
    ldgno: null,
    uniqid,
    accode: '0',
    empname: '',
    empgujname: '',
    fathername: '',
    ldgmailadd: '',
    city: '',
    pin: '',
    ldgpanno: '',
    joindate: null,
    desig: '',
    empdept: '',
    department: '',
    category: '',
    birthdate: null,
    age: '',
    sex: 'M',
    education: '',
    nominee: '',
    nomineerelation: '',
    salarytype: 'FIXED',
    salaryamt: '0',
    rate: '0',
    hra: '0',
    hrarate: '0',
    ca: '0',
    carate: '0',
    ea: '0',
    earate: '0',
    tds_amt: '0',
    perbonus: '0',
    fuelallowance: '0',
    loaninstpb: '0',
    salarycd: null,
    salaryname: '',
    loaninst: String(stdLoan || 0),
    paymode: 'CASH',
    bankaccno: '',
    bankaccopdt: null,
    ot: true,
    pfno: '',
    uanno: '',
    wagelimitforpf: '0',
    esino: '',
    edlino: '',
    bloodgroup: '',
    form24code: '0',
    fileno: '',
    dispeno: '',
    licno: '',
    licjoindt: null,
    unit: 'ALL',
    resigndt: null,
    notes: '',
    overtime_enabled: false,
    contract_enabled: false,
    allowed_job_rate_ids: [],
    allowed_job_rates: [],
  };
}

function employeeToForm(emp) {
  const name = emp.empname || emp.ldgname || '';
  return {
    ldgno: emp.ldgno,
    uniqid: emp.uniqid || `EMP-${String(emp.ldgno).padStart(4, '0')}`,
    accode: emp.acccode != null ? String(emp.acccode) : '0',
    empname: name,
    empgujname: emp.empgujname || '',
    fathername: emp.fathername || '',
    ldgmailadd: emp.ldgmailadd || '',
    city: emp.city || '',
    pin: emp.pin || '',
    ldgpanno: emp.ldgpanno || '',
    joindate: emp.joindate || null,
    desig: emp.desig || '',
    empdept: emp.empdept != null ? String(emp.empdept) : '',
    department: emp.department || emp.deptname || '',
    category: emp.category || '',
    birthdate: emp.birthdate || null,
    age: emp.age ? String(emp.age) : '',
    sex: (emp.sex || 'M').toUpperCase().startsWith('F') ? 'F' : 'M',
    education: emp.education || '',
    nominee: emp.nominee || '',
    nomineerelation: emp.nomineerelation || '',
    salarytype: (emp.salarytype || 'FIXED').toUpperCase(),
    salaryamt: fmtNum(emp.salaryamt),
    rate: fmtNum(emp.rate),
    hra: fmtNum(emp.hra),
    hrarate: fmtNum(emp.hrarate),
    ca: fmtNum(emp.ca),
    carate: fmtNum(emp.carate),
    ea: fmtNum(emp.ea),
    earate: fmtNum(emp.earate),
    tds_amt: fmtNum(emp.tds_amt),
    perbonus: fmtNum(emp.perbonus),
    fuelallowance: fmtNum(emp.fuelallowance),
    loaninstpb: fmtNum(emp.loaninstpb),
    salarycd: emp.salarycd ?? null,
    salaryname: emp.salaryname || '',
    loaninst: fmtNum(emp.loaninst),
    paymode: (emp.paymode || 'CASH').toUpperCase() === 'BANK' ? 'BANK' : 'CASH',
    bankaccno: emp.bankaccno || '',
    bankaccopdt: emp.bankaccopdt || null,
    ot: Boolean(emp.ot),
    pfno: emp.pfno || '',
    uanno: emp.uanno || '',
    wagelimitforpf: fmtNum(emp.wagelimitforpf),
    esino: emp.esino || '',
    edlino: emp.edlino || '',
    bloodgroup: emp.bloodgroup || '',
    form24code: String(emp.form24code ?? 0),
    fileno: emp.fileno || '',
    dispeno: emp.dispeno || '',
    licno: emp.licno || '',
    licjoindt: emp.licjoindt || null,
    unit: emp.unit || 'ALL',
    resigndt: emp.resigndt || null,
    notes: emp.notes || '',
    overtime_enabled: Boolean(emp.overtime_enabled),
    contract_enabled: Boolean(emp.contract_enabled),
    allowed_job_rate_ids: Array.isArray(emp.allowed_job_rate_ids) ? emp.allowed_job_rate_ids : [],
    allowed_job_rates: Array.isArray(emp.allowed_job_rates) ? emp.allowed_job_rates : [],
  };
}

const inputBaseClass =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-100 disabled:text-slate-500 disabled:border-slate-200 disabled:cursor-not-allowed read-only:bg-slate-50 read-only:text-slate-700';

const inputRightClass = `${inputBaseClass} text-right tabular-nums`;

export default function App() {
  const [mode, setMode] = useState('view'); // 'view' | 'add' | 'edit'
  const [activeTab, setActiveTab] = useState('profile'); // 'profile' | 'salary' | 'statutory' | 'history'

  const [meta, setMeta] = useState({
    departments: [],
    categories: [],
    units: ['ALL'],
    designations: [],
    educations: [],
    nominee_relations: [],
    setup: { workdays: 26, stdloanded: 300 },
  });

  const [employees, setEmployees] = useState([]);
  const [itemsCatalog, setItemsCatalog] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingList, setLoadingList] = useState(false);

  const [form, setForm] = useState(() => createEmptyForm(300, ''));
  const [initialSnapshot, setInitialSnapshot] = useState(() =>
    JSON.stringify(createEmptyForm(300, ''))
  );
  const [clLoan, setClLoan] = useState(0);
  const [salaryHistory, setSalaryHistory] = useState([]);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [saving, setSaving] = useState(false);

  // Passport photo state
  const [hasServerPhoto, setHasServerPhoto] = useState(false);
  const [photoCacheKey, setPhotoCacheKey] = useState(() => Date.now());
  const [photoState, setPhotoState] = useState({
    file: null,
    previewUrl: null,
    removeRequested: false,
  });
  const [photoDragActive, setPhotoDragActive] = useState(false);
  const photoInputRef = useRef(null);

  // On-demand Gujarati Name visibility & virtual keyboard
  const [showGujaratiName, setShowGujaratiName] = useState(false);
  const [gujKeyboardOpen, setGujKeyboardOpen] = useState(false);

  // Documents / Attachments state
  const [attachments, setAttachments] = useState([]);
  const [stagedAttachments, setStagedAttachments] = useState([]);
  const [loadingAttachments, setLoadingAttachments] = useState(false);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [attachmentDraft, setAttachmentDraft] = useState(() => ({
    doc_date: todayIso(),
    doc_type: '',
    description: '',
    file: null,
  }));
  const [confirmDeleteAttachmentId, setConfirmDeleteAttachmentId] = useState(null);
  const [previewAttachment, setPreviewAttachment] = useState(null);
  const attachmentFileRef = useRef(null);
  const stagedAttachmentsRef = useRef([]);
  stagedAttachmentsRef.current = stagedAttachments;

  // Salary Register PDF import state
  const salaryPdfInputRef = useRef(null);
  const [parsingSalaryPdf, setParsingSalaryPdf] = useState(false);
  const [importingSalaryPdf, setImportingSalaryPdf] = useState(false);
  const [salaryPdfPreview, setSalaryPdfPreview] = useState(null);
  const [pendingPdfReplace, setPendingPdfReplace] = useState(null);
  const [replaceExistingPdf, setReplaceExistingPdf] = useState(false);

  // Company profile & active company state
  const [companies, setCompanies] = useState([]);
  const [activeCompany, setActiveCompany] = useState(null);
  const [companyModalOpen, setCompanyModalOpen] = useState(false);
  const [slipFilter, setSlipFilter] = useState(null); // null | { ldgno, uniqid, month_year }
  const [statutoryModalOpen, setStatutoryModalOpen] = useState(false);

  // Authentication & RBAC state
  const [authChecking, setAuthChecking] = useState(() => Boolean(getAuthToken()));
  const [currentUser, setCurrentUser] = useState(null);
  const [changeCredsOpen, setChangeCredsOpen] = useState(false);
  const [userMgmtOpen, setUserMgmtOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef(null);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setMoreMenuOpen(false);
      }
    };
    const handlePointerOutside = (e) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target)) {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerOutside);
    document.addEventListener('touchstart', handlePointerOutside);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerOutside);
      document.removeEventListener('touchstart', handlePointerOutside);
    };
  }, [moreMenuOpen]);

  const isAdmin = Boolean(currentUser?.is_admin);
  const canModify = Boolean(isAdmin || currentUser?.can_modify);
  const canDelete = Boolean(isAdmin || currentUser?.can_delete);
  const canViewSalary = Boolean(isAdmin || currentUser?.can_view_salary);
  const canViewRates = Boolean(isAdmin || currentUser?.can_view_rates);

  const allowedModules = useMemo(
    () =>
      new Set(
        isAdmin
          ? [
              'employee_details',
              'salary_details',
              'daily_attendance',
              'item_job_rates',
              'monthly_slips',
              'statutory_reports',
              'wage_register',
            ]
          : currentUser?.allowed_modules || []
      ),
    [isAdmin, currentUser]
  );

  const hasModule = useCallback(
    (mod) => isAdmin || allowedModules.has(mod),
    [isAdmin, allowedModules]
  );

  useEffect(() => {
    const token = getAuthToken();
    if (!token) {
      setAuthChecking(false);
      return;
    }
    let cancelled = false;
    fetchCurrentUser()
      .then((user) => {
        if (!cancelled) setCurrentUser(user);
      })
      .catch(() => {
        if (!cancelled) {
          clearAuthToken();
          setCurrentUser(null);
        }
      })
      .finally(() => {
        if (!cancelled) setAuthChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onUnauthorized = () => {
      setCurrentUser(null);
      setAuthChecking(false);
    };
    window.addEventListener('payroll-unauthorized', onUnauthorized);
    return () => window.removeEventListener('payroll-unauthorized', onUnauthorized);
  }, []);

  // Dashboard sidebar & section navigation (collapsed by default on mobile < 768px)
  const [contractModalOpen, setContractModalOpen] = useState(false);
  const activeFyLabel = useMemo(() => {
    const now = new Date();
    const fyStart = now.getMonth() + 1 >= 4 ? now.getFullYear() : now.getFullYear() - 1;
    return `FY ${fyStart}–${String(fyStart + 1).slice(-2)}`;
  }, []);
  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = (e) => {
      if (e.matches) setSidebarOpen(false);
    };
    if (mq.matches) setSidebarOpen(false);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const [activeSection, setActiveSection] = useState('employees'); // 'employees' | 'salary' | 'attendance' | 'items'
  useEffect(() => {
    if (!currentUser) return;
    const sectionModuleMap = {
      employees: 'employee_details',
      salary: 'salary_details',
      attendance: 'daily_attendance',
      items: 'item_job_rates',
    };
    const needed = sectionModuleMap[activeSection];
    if (needed && !hasModule(needed)) {
      const fallbackOrder = [
        ['employees', 'employee_details'],
        ['salary', 'salary_details'],
        ['attendance', 'daily_attendance'],
        ['items', 'item_job_rates'],
      ];
      const next = fallbackOrder.find(([, mod]) => hasModule(mod));
      if (next) setActiveSection(next[0]);
    }
  }, [currentUser, activeSection, hasModule]);

  useEffect(() => {
    if (!currentUser || !hasModule('employee_details')) return;
    if (activeSection === 'employees') {
      fetchItems().then(setItemsCatalog).catch(() => {});
    }
  }, [activeSection, currentUser, hasModule]);
  const [salaryRefreshKey, setSalaryRefreshKey] = useState(0);
  const [sheetImportOpen, setSheetImportOpen] = useState(false);
  const [sheetInitialPreview, setSheetInitialPreview] = useState(null);
  const [wageRegisterState, setWageRegisterState] = useState(null); // null | { previewOverride }

  // Inline guards / confirmations
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState(null); // { label, onProceed }

  // Feedback banner
  const [banner, setBanner] = useState(null); // { type: 'success'|'error', message: string }

  const [pfModal, setPfModal] = useState({
    open: false,
    saving: false,
    data: { empbankcode: '', empbankname: '', empbankadd: '' },
  });

  const fieldRefs = useRef({});
  const registerRef = (name) => (el) => {
    fieldRefs.current[name] = el;
  };

  const workdays = meta.setup?.workdays > 0 ? meta.setup.workdays : 26;
  const isFormLocked = mode === 'view';
  const isDirty = useMemo(
    () =>
      (mode === 'add' || mode === 'edit') &&
      (JSON.stringify(form) !== initialSnapshot ||
        Boolean(photoState.file) ||
        photoState.removeRequested ||
        (mode === 'add' && stagedAttachments.length > 0)),
    [mode, form, initialSnapshot, photoState.file, photoState.removeRequested, stagedAttachments.length]
  );

  const clearStagedAttachments = useCallback(() => {
    setStagedAttachments((prev) => {
      prev.forEach((item) => {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      });
      return [];
    });
  }, []);

  const resetAttachmentDraft = useCallback(() => {
    setAttachmentDraft({
      doc_date: todayIso(),
      doc_type: '',
      description: '',
      file: null,
    });
    setConfirmDeleteAttachmentId(null);
    if (attachmentFileRef.current) {
      attachmentFileRef.current.value = '';
    }
  }, []);

  useEffect(() => {
    return () => {
      stagedAttachmentsRef.current.forEach((item) => {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      });
    };
  }, []);

  const resetPhotoState = useCallback(() => {
    setPhotoState((prev) => {
      if (prev.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return { file: null, previewUrl: null, removeRequested: false };
    });
    if (photoInputRef.current) {
      photoInputRef.current.value = '';
    }
  }, []);

  useEffect(() => {
    return () => {
      if (photoState.previewUrl) {
        URL.revokeObjectURL(photoState.previewUrl);
      }
    };
  }, [photoState.previewUrl]);

  const totalSalary = useMemo(() => {
    const hra = toNum(form.hra);
    const ca = toNum(form.ca);
    const ea = toNum(form.ea);
    if (form.salarytype === 'DAILY WAGES') {
      return round2(toNum(form.rate) + hra + ca + ea);
    }
    return round2(toNum(form.salaryamt) + hra + ca + ea);
  }, [form.salarytype, form.salaryamt, form.rate, form.hra, form.ca, form.ea]);

  const grossDailyRate = useMemo(() => {
    if (form.salarytype === 'DAILY WAGES') {
      return round2(toNum(form.rate) + toNum(form.hra) + toNum(form.ca) + toNum(form.ea));
    }
    return round2((toNum(form.salaryamt) + toNum(form.hra) + toNum(form.ca) + toNum(form.ea)) / workdays);
  }, [form.salarytype, form.salaryamt, form.rate, form.hra, form.ca, form.ea, workdays]);

  const focusField = useCallback((fieldName) => {
    const tab = FIELD_TAB_MAP[fieldName];
    if (tab) setActiveTab(tab);
    setTimeout(() => {
      const el = fieldRefs.current[fieldName];
      if (el && !el.disabled) {
        el.focus();
        el.select?.();
      }
    }, 30);
  }, []);

  const showError = useCallback(
    (message, field = null) => {
      setBanner({ type: 'error', message });
      if (field) focusField(field);
    },
    [focusField]
  );

  const showSuccess = useCallback((message) => {
    setBanner({ type: 'success', message });
  }, []);

  const refreshList = useCallback(async (q = searchQuery) => {
    setLoadingList(true);
    try {
      const rows = await fetchEmployees(q);
      setEmployees(rows);
      return rows;
    } catch (err) {
      setBanner({ type: 'error', message: err.message || 'Failed to load employee list.' });
      return [];
    } finally {
      setLoadingList(false);
    }
  }, [searchQuery]);

  const loadEmployee = useCallback(async (ldgno, targetMode = 'view') => {
    setLoadingDetail(true);
    setLoadingAttachments(true);
    setConfirmDeleteOpen(false);
    setPendingAction(null);
    resetPhotoState();
    clearStagedAttachments();
    resetAttachmentDraft();
    try {
      const [detail, attList] = await Promise.all([
        fetchEmployeeDetail(ldgno),
        fetchEmployeeAttachments(ldgno).catch(() => []),
      ]);
      const mapped = employeeToForm(detail.employee);
      setShowGujaratiName(Boolean(mapped.empgujname.trim()));
      setGujKeyboardOpen(false);
      setMode(targetMode);
      setForm(mapped);
      setInitialSnapshot(JSON.stringify(mapped));
      setHasServerPhoto(Boolean(detail.employee.has_photo));
      setPhotoCacheKey(Date.now());
      setClLoan(detail.cl_loan ?? 0);
      setSalaryHistory(detail.salary_history ?? []);
      setAttachments(attList);
      setBanner(null);
    } catch (err) {
      setBanner({ type: 'error', message: err.message || 'Unable to load employee details.' });
    } finally {
      setLoadingDetail(false);
      setLoadingAttachments(false);
    }
  }, [clearStagedAttachments, resetAttachmentDraft, resetPhotoState]);

  const refreshCompanies = useCallback(async () => {
    try {
      const res = await fetchCompanies();
      setCompanies(res.companies || []);
      setActiveCompany(res.active_company || null);
    } catch {
      // keep existing state on transient error
    }
  }, []);

  // Initial load
  useEffect(() => {
    if (!currentUser) return;
    let cancelled = false;
    (async () => {
      try {
        const [metaData, list, companyData] = await Promise.all([
          fetchEmployeeMeta(),
          fetchEmployees(''),
          fetchCompanies().catch(() => ({ companies: [], active_company: null })),
        ]);
        if (cancelled) return;
        setMeta(metaData);
        setEmployees(list);
        setCompanies(companyData.companies || []);
        setActiveCompany(companyData.active_company || null);
        if (list.length > 0) {
          await loadEmployee(list[0].ldgno, 'view');
        } else {
          const empty = createEmptyForm(metaData.setup?.stdloanded ?? 300, '');
          setForm(empty);
          setInitialSnapshot(JSON.stringify(empty));
        }
      } catch (err) {
        if (!cancelled) {
          setBanner({ type: 'error', message: err.message || 'Failed to initialize Payroll module.' });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadEmployee, currentUser]);

  // Debounced search on left rail
  useEffect(() => {
    if (!currentUser) return;
    const timer = setTimeout(() => {
      refreshList(searchQuery);
    }, 180);
    return () => clearTimeout(timer);
  }, [searchQuery, refreshList, currentUser]);

  const runWithDirtyGuard = useCallback(
    (label, actionFn) => {
      if (isDirty) {
        setPendingAction({ label, onProceed: actionFn });
      } else {
        actionFn();
      }
    },
    [isDirty]
  );

  const startAddMode = useCallback(async () => {
    setConfirmDeleteOpen(false);
    setPendingAction(null);
    setBanner(null);
    resetPhotoState();
    clearStagedAttachments();
    resetAttachmentDraft();
    try {
      const res = await fetchNextEmployeeCode();
      const fresh = createEmptyForm(meta.setup?.stdloanded ?? 300, res.uniqid || 'EMP-0001');
      setShowGujaratiName(false);
      setGujKeyboardOpen(false);
      setMode('add');
      setActiveTab('profile');
      setForm(fresh);
      setInitialSnapshot(JSON.stringify(fresh));
      setHasServerPhoto(false);
      setClLoan(0);
      setSalaryHistory([]);
      setAttachments([]);
      setTimeout(() => {
        fieldRefs.current.empname?.focus();
      }, 30);
    } catch (err) {
      showError(err.message || 'Failed to generate next employee code.');
    }
  }, [meta.setup?.stdloanded, resetPhotoState, showError]);

  const handleAddClick = () => {
    runWithDirtyGuard('discard unsaved changes and start a new employee', startAddMode);
  };

  const handleEditClick = () => {
    if (!form.ldgno) return;
    setConfirmDeleteOpen(false);
    setPendingAction(null);
    setBanner(null);
    setShowGujaratiName(Boolean(form.empgujname.trim()));
    setMode('edit');
    setInitialSnapshot(JSON.stringify(form));
    setTimeout(() => {
      fieldRefs.current.empname?.focus();
    }, 30);
  };

  const handleEmpNameChange = useCallback((nextName) => {
    setForm((prev) => ({ ...prev, empname: nextName }));
  }, []);

  const handleGujNameChange = useCallback((e) => {
    const inputEl = e.target;
    const rawValue = inputEl.value;
    const cursorPos = inputEl.selectionStart ?? rawValue.length;
    const { text: nextGuj, cursor: nextCursor } = transliterateInlineGujarati(rawValue, cursorPos);
    setForm((prev) => ({ ...prev, empgujname: nextGuj }));
    if (nextGuj !== rawValue) {
      requestAnimationFrame(() => {
        const el = fieldRefs.current.empgujname;
        if (el && document.activeElement === el) {
          el.setSelectionRange(nextCursor, nextCursor);
        }
      });
    }
  }, []);

  const handleSyncGujFromEnglish = useCallback(() => {
    if (isFormLocked) return;
    const synced = transliterateToGujarati(form.empname);
    setShowGujaratiName(true);
    setForm((prev) => ({ ...prev, empgujname: synced }));
    setTimeout(() => {
      fieldRefs.current.empgujname?.focus();
    }, 20);
  }, [form.empname, isFormLocked]);

  const handleGujVirtualInsert = useCallback(
    (char) => {
      if (isFormLocked) return;
      const el = fieldRefs.current.empgujname;
      const start = el?.selectionStart;
      const end = el?.selectionEnd;

      setForm((prev) => {
        const current = prev.empgujname || '';
        const s = typeof start === 'number' ? start : current.length;
        const e = typeof end === 'number' ? end : current.length;
        const nextVal = current.slice(0, s) + char + current.slice(e);
        const nextCursor = s + char.length;
        requestAnimationFrame(() => {
          const target = fieldRefs.current.empgujname;
          if (target) {
            target.focus();
            target.setSelectionRange(nextCursor, nextCursor);
          }
        });
        return { ...prev, empgujname: nextVal };
      });
    },
    [isFormLocked]
  );

  const handleGujVirtualBackspace = useCallback(() => {
    if (isFormLocked) return;
    const el = fieldRefs.current.empgujname;
    const start = el?.selectionStart;
    const end = el?.selectionEnd;

    setForm((prev) => {
      const current = prev.empgujname || '';
      const s = typeof start === 'number' ? start : current.length;
      const e = typeof end === 'number' ? end : current.length;
      let nextVal = current;
      let nextCursor = s;

      if (s !== e) {
        nextVal = current.slice(0, s) + current.slice(e);
        nextCursor = s;
      } else if (s > 0) {
        const charsBefore = Array.from(current.slice(0, s));
        charsBefore.pop();
        const newBefore = charsBefore.join('');
        nextVal = newBefore + current.slice(s);
        nextCursor = newBefore.length;
      }

      requestAnimationFrame(() => {
        const target = fieldRefs.current.empgujname;
        if (target) {
          target.focus();
          target.setSelectionRange(nextCursor, nextCursor);
        }
      });
      return { ...prev, empgujname: nextVal };
    });
  }, [isFormLocked]);

  const handleGujVirtualClear = useCallback(() => {
    if (isFormLocked) return;
    setForm((prev) => ({ ...prev, empgujname: '' }));
    requestAnimationFrame(() => {
      fieldRefs.current.empgujname?.focus();
    });
  }, [isFormLocked]);

  const handleCancelForm = async () => {
    setConfirmDeleteOpen(false);
    setPendingAction(null);
    setBanner(null);
    if (mode === 'add') {
      if (employees.length > 0) {
        await loadEmployee(employees[0].ldgno, 'view');
      } else {
        const empty = createEmptyForm(meta.setup?.stdloanded ?? 300, '');
        resetPhotoState();
        setHasServerPhoto(false);
        setShowGujaratiName(false);
        setMode('view');
        setForm(empty);
        setInitialSnapshot(JSON.stringify(empty));
        setClLoan(0);
        setSalaryHistory([]);
      }
      return;
    }

    if (mode === 'edit') {
      if (form.ldgno) {
        await loadEmployee(form.ldgno, 'view');
      } else {
        setMode('view');
      }
    }
  };

  const handleSelectEmployee = (ldgno) => {
    if (ldgno === form.ldgno && mode === 'view') return;
    runWithDirtyGuard('discard unsaved changes and switch employee', () => {
      loadEmployee(ldgno, 'view');
    });
  };

  const handleConfirmDelete = async () => {
    if (!form.ldgno) return;
    setSaving(true);
    try {
      await deleteEmployee(form.ldgno);
      setConfirmDeleteOpen(false);
      const deletedCode = form.uniqid;
      const deletedName = form.empname;
      const updatedList = await refreshList(searchQuery);
      if (updatedList.length > 0) {
        await loadEmployee(updatedList[0].ldgno, 'view');
      } else {
        const empty = createEmptyForm(meta.setup?.stdloanded ?? 300, '');
        resetPhotoState();
        clearStagedAttachments();
        resetAttachmentDraft();
        setAttachments([]);
        setPreviewAttachment(null);
        setHasServerPhoto(false);
        setShowGujaratiName(false);
        setMode('view');
        setForm(empty);
        setInitialSnapshot(JSON.stringify(empty));
        setClLoan(0);
        setSalaryHistory([]);
      }
      showSuccess(`Deleted ${deletedCode} (${deletedName}).`);
    } catch (err) {
      setConfirmDeleteOpen(false);
      showError(err.message || 'Failed to delete employee record.');
    } finally {
      setSaving(false);
    }
  };

  const updateSalaryField = (field, rawValue) => {
    setForm((prev) => {
      const next = { ...prev, [field]: rawValue };
      const stype = next.salarytype;

      if (field === 'salarytype') {
        if (rawValue === 'DAILY WAGES') {
          next.salaryamt = '0';
          next.hrarate = fmtNum(toNum(next.hra));
          next.carate = fmtNum(toNum(next.ca));
          next.earate = fmtNum(toNum(next.ea));
        } else {
          next.rate = fmtNum(round2(toNum(next.salaryamt) / workdays));
          next.hrarate = fmtNum(round2(toNum(next.hra) / workdays));
          next.carate = fmtNum(round2(toNum(next.ca) / workdays));
          next.earate = fmtNum(round2(toNum(next.ea) / workdays));
        }
        return next;
      }

      const num = toNum(rawValue);
      if (stype === 'DAILY WAGES') {
        if (field === 'hra') next.hrarate = fmtNum(num);
        if (field === 'ca') next.carate = fmtNum(num);
        if (field === 'ea') next.earate = fmtNum(num);
      } else {
        if (field === 'salaryamt') next.rate = fmtNum(round2(num / workdays));
        if (field === 'hra') next.hrarate = fmtNum(round2(num / workdays));
        if (field === 'ca') next.carate = fmtNum(round2(num / workdays));
        if (field === 'ea') next.earate = fmtNum(round2(num / workdays));
      }
      return next;
    });
  };

  const handleBirthDateChange = (iso) => {
    setForm((prev) => {
      let nextAge = prev.age;
      if (iso) {
        const yr = Number(iso.slice(0, 4));
        if (yr > 1900) {
          nextAge = String(Math.max(0, new Date().getFullYear() - yr));
        }
      }
      return { ...prev, birthdate: iso, age: nextAge };
    });
  };

  const handlePayModeChange = (val) => {
    const upper = val.toUpperCase();
    setForm((prev) => ({
      ...prev,
      paymode: upper,
      bankaccopdt: upper === 'CASH' ? null : prev.bankaccopdt,
    }));
  };

  const handlePhotoSelected = useCallback(
    (file) => {
      if (!file || isFormLocked) return;
      const normalizedType = file.type === 'image/jpg' ? 'image/jpeg' : file.type;
      if (!ALLOWED_PHOTO_TYPES.includes(normalizedType)) {
        showError('Unsupported image type. Please choose a JPEG, PNG, or WebP photo.');
        return;
      }
      if (file.size <= 0) {
        showError('Selected photo file is empty.');
        return;
      }
      if (file.size > MAX_PHOTO_BYTES) {
        showError('Photo exceeds the maximum allowed size of 2 MB.');
        return;
      }
      const nextPreviewUrl = URL.createObjectURL(file);
      setPhotoState((prev) => {
        if (prev.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        return { file, previewUrl: nextPreviewUrl, removeRequested: false };
      });
      setBanner(null);
    },
    [isFormLocked, showError]
  );

  const handleRemovePhotoClick = useCallback(() => {
    if (isFormLocked) return;
    setPhotoState((prev) => {
      if (prev.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return {
        file: null,
        previewUrl: null,
        removeRequested: hasServerPhoto,
      };
    });
    if (photoInputRef.current) {
      photoInputRef.current.value = '';
    }
  }, [hasServerPhoto, isFormLocked]);

  const handleSave = async (e) => {
    if (e) e.preventDefault();
    if (saving || isFormLocked) return;

    if (!form.empname.trim()) {
      showError('Employee Name is required.', 'empname');
      return;
    }
    const derivedAge =
      toNum(form.age) > 0
        ? Math.trunc(toNum(form.age))
        : form.birthdate
          ? Math.max(0, new Date().getFullYear() - Number(form.birthdate.slice(0, 4)))
          : 0;
    if (derivedAge <= 0) {
      showError('Age must be greater than zero (or provide a valid Birth Date).', 'age');
      return;
    }
    if (form.salarytype !== 'DAILY WAGES' && toNum(form.salaryamt) <= 0) {
      showError('Salary Rs. must be greater than zero.', 'salaryamt');
      return;
    }
    if (form.salarytype === 'DAILY WAGES' && toNum(form.rate) <= 0) {
      showError('Daily Rate must be greater than zero for Daily Wages.', 'rate');
      return;
    }
    if (form.paymode === 'BANK' && (!form.bankaccno.trim() || form.bankaccno.trim() === '0')) {
      showError('Bank A/c No. is required when Payment Mode is Bank.', 'bankaccno');
      return;
    }
    const pfTrim = form.pfno.trim();
    const pfIsSet = Boolean(
      pfTrim && pfTrim !== '0' && (Number.isNaN(Number(pfTrim)) || Number(pfTrim) > 0)
    );
    if (pfIsSet && toNum(form.wagelimitforpf) <= 0) {
      showError('Salary Limit (for PF) cannot be zero when P.F. No. is specified.', 'wagelimitforpf');
      return;
    }

    const payload = {
      ldgno: mode === 'edit' ? form.ldgno : null,
      uniqid: form.uniqid,
      accode: Math.trunc(toNum(form.accode)),
      empname: form.empname.trim(),
      ldgname: form.empname.trim(),
      empgujname: form.empgujname,
      fathername: form.fathername,
      ldgmailadd: form.ldgmailadd,
      city: form.city,
      pin: form.pin,
      ldgpanno: form.ldgpanno,
      joindate: form.joindate,
      desig: form.desig,
      department: form.department,
      empdept: form.empdept ? Number(form.empdept) : null,
      category: form.category,
      birthdate: form.birthdate,
      age: derivedAge,
      sex: form.sex,
      education: form.education,
      nominee: form.nominee,
      nomineerelation: form.nomineerelation,
      salarytype: form.salarytype,
      salaryamt: toNum(form.salaryamt),
      rate: toNum(form.rate),
      hra: toNum(form.hra),
      hrarate: toNum(form.hrarate),
      ca: toNum(form.ca),
      carate: toNum(form.carate),
      ea: toNum(form.ea),
      earate: toNum(form.earate),
      tds_amt: toNum(form.tds_amt),
      perbonus: toNum(form.perbonus),
      fuelallowance: toNum(form.fuelallowance),
      loaninstpb: toNum(form.loaninstpb),
      salarycd: form.salarycd ? Number(form.salarycd) : null,
      salaryname: form.salaryname,
      loaninst: toNum(form.loaninst),
      paymode: form.paymode,
      bankaccno: form.bankaccno,
      bankaccopdt: form.paymode === 'BANK' ? form.bankaccopdt : null,
      ot: Boolean(form.ot),
      pfno: form.pfno,
      uanno: form.uanno,
      wagelimitforpf: pfIsSet ? toNum(form.wagelimitforpf) : 0,
      esino: form.esino,
      edlino: form.edlino,
      bloodgroup: form.bloodgroup,
      form24code: Math.trunc(toNum(form.form24code)),
      fileno: form.fileno,
      dispeno: form.dispeno,
      licno: form.licno,
      licjoindt: form.licjoindt || form.joindate,
      unit: form.unit || 'ALL',
      resigndt: form.resigndt,
      notes: form.notes,
      overtime_enabled: Boolean(form.overtime_enabled),
      contract_enabled: Boolean(form.contract_enabled),
      allowed_job_rate_ids: Array.isArray(form.allowed_job_rate_ids) ? form.allowed_job_rate_ids : [],
      allowed_job_rates: Array.isArray(form.allowed_job_rates) ? form.allowed_job_rates : [],
    };

    setSaving(true);
    setBanner(null);
    try {
      const saved =
        mode === 'add'
          ? await createEmployee(payload)
          : await updateEmployee(form.ldgno, payload);

      const savedLdgno = saved.employee.ldgno;
      let nextHasPhoto = Boolean(saved.employee.has_photo);
      let photoWarning = null;

      if (photoState.file) {
        try {
          const photoRes = await uploadEmployeePhoto(savedLdgno, photoState.file);
          nextHasPhoto = Boolean(photoRes.has_photo);
        } catch (photoErr) {
          photoWarning = photoErr.message || 'Employee saved, but photo upload failed.';
        }
      } else if (mode === 'edit' && photoState.removeRequested) {
        try {
          await deleteEmployeePhoto(savedLdgno);
          nextHasPhoto = false;
        } catch (photoErr) {
          photoWarning = photoErr.message || 'Employee saved, but photo removal failed.';
        }
      }

      if (mode === 'add' && stagedAttachments.length > 0) {
        for (const staged of stagedAttachments) {
          try {
            await uploadEmployeeAttachment(savedLdgno, {
              file: staged.file,
              doc_date: staged.doc_date,
              description: staged.description,
              doc_type: staged.doc_type,
            });
          } catch (attErr) {
            photoWarning =
              photoWarning || attErr.message || 'Employee saved, but an attachment upload failed.';
          }
        }
        clearStagedAttachments();
      }

      const freshAttachments = await fetchEmployeeAttachments(savedLdgno).catch(() => []);
      const mapped = employeeToForm({ ...saved.employee, has_photo: nextHasPhoto });
      const wasAdd = mode === 'add';
      resetPhotoState();
      resetAttachmentDraft();
      setHasServerPhoto(nextHasPhoto);
      setAttachments(freshAttachments);
      setEmployees((prev) =>
        prev.map((item) =>
          item.ldgno === savedLdgno
            ? { ...item, has_photo: nextHasPhoto, attachments_count: freshAttachments.length }
            : item
        )
      );
      setPhotoCacheKey(Date.now());
      setGujKeyboardOpen(false);
      setMode('view');
      setForm(mapped);
      setInitialSnapshot(JSON.stringify(mapped));
      setClLoan(saved.cl_loan ?? 0);
      setSalaryHistory(saved.salary_history ?? []);
      await Promise.all([
        refreshList(searchQuery),
        fetchEmployeeMeta().then(setMeta).catch(() => {}),
      ]);
      if (photoWarning) {
        showError(photoWarning);
      } else {
        showSuccess(
          wasAdd
            ? `Created employee ${mapped.uniqid} (${mapped.empname}).`
            : `Updated employee ${mapped.uniqid} (${mapped.empname}).`
        );
      }
    } catch (err) {
      showError(err.message || 'Failed to save employee record.', err.field || null);
    } finally {
      setSaving(false);
    }
  };

  const handleOpenPfModal = async () => {
    if (!form.ldgno || mode === 'add') {
      showError('Save the employee record before editing EPF Form 19 bank details.');
      return;
    }
    try {
      const data = await fetchPfBank(form.ldgno);
      setPfModal({
        open: true,
        saving: false,
        data: {
          empbankcode: data.empbankcode || '',
          empbankname: data.empbankname || '',
          empbankadd: data.empbankadd || '',
        },
      });
    } catch (err) {
      showError(err.message || 'Unable to load EPF Form 19 bank details.');
    }
  };

  const handleSavePfBank = async (payload) => {
    if (!form.ldgno) return;
    setPfModal((prev) => ({ ...prev, saving: true }));
    try {
      const updated = await updatePfBank(form.ldgno, payload);
      setPfModal({ open: false, saving: false, data: updated });
      showSuccess('Updated EPF Form No. 19 bank remittance details.');
    } catch (err) {
      setPfModal((prev) => ({ ...prev, saving: false }));
      showError(err.message || 'Failed to save EPF Form 19 bank details.');
    }
  };

  const handleSelectAttachmentPreset = (preset) => {
    setAttachmentDraft((prev) => {
      const isSame = prev.doc_type === preset;
      const nextType = isSame ? '' : preset;
      const prevDefault = prev.doc_type ? `${prev.doc_type} Document` : '';
      const shouldPrefillDesc =
        !prev.description.trim() || prev.description.trim() === prevDefault;
      return {
        ...prev,
        doc_type: nextType,
        description: shouldPrefillDesc
          ? nextType
            ? `${nextType} Document`
            : ''
          : prev.description,
      };
    });
  };

  const handleAttachmentFileChange = (file) => {
    if (!file) {
      setAttachmentDraft((prev) => ({ ...prev, file: null }));
      return;
    }
    const normalizedType = file.type === 'image/jpg' ? 'image/jpeg' : file.type;
    if (!ALLOWED_ATTACHMENT_TYPES.includes(normalizedType)) {
      showError('Unsupported file type. Allowed formats: PDF, JPEG, PNG, WebP.');
      if (attachmentFileRef.current) attachmentFileRef.current.value = '';
      return;
    }
    if (file.size <= 0) {
      showError('Selected document file is empty.');
      if (attachmentFileRef.current) attachmentFileRef.current.value = '';
      return;
    }
    setBanner(null);
    setAttachmentDraft((prev) => ({ ...prev, file }));
  };

  const handleUploadAttachmentClick = async () => {
    if (uploadingAttachment) return;
    if (!attachmentDraft.doc_date) {
      showError('Please select a valid document date.');
      return;
    }
    if (!attachmentDraft.description.trim()) {
      showError('Please enter a description for the document.');
      return;
    }
    if (!attachmentDraft.file) {
      showError('Please choose a PDF, JPG, PNG, or WebP file to attach.');
      return;
    }

    if (mode === 'add' || !form.ldgno) {
      const file = attachmentDraft.file;
      const mime = file.type === 'image/jpg' ? 'image/jpeg' : file.type;
      const previewUrl = URL.createObjectURL(file);
      setStagedAttachments((prev) => [
        {
          localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          file,
          previewUrl,
          doc_date: attachmentDraft.doc_date,
          doc_type: attachmentDraft.doc_type || null,
          description: attachmentDraft.description.trim(),
          file_name: file.name,
          mime_type: mime,
          file_size: file.size,
        },
        ...prev,
      ]);
      resetAttachmentDraft();
      showSuccess('Document staged. It will be uploaded when you save the employee.');
      return;
    }

    setUploadingAttachment(true);
    setBanner(null);
    try {
      await uploadEmployeeAttachment(form.ldgno, {
        file: attachmentDraft.file,
        doc_date: attachmentDraft.doc_date,
        description: attachmentDraft.description.trim(),
        doc_type: attachmentDraft.doc_type || null,
      });
      const updated = await fetchEmployeeAttachments(form.ldgno);
      setAttachments(updated);
      setEmployees((prev) =>
        prev.map((item) =>
          item.ldgno === form.ldgno ? { ...item, attachments_count: updated.length } : item
        )
      );
      resetAttachmentDraft();
      showSuccess('Document uploaded successfully.');
    } catch (err) {
      showError(err.message || 'Failed to upload document.');
    } finally {
      setUploadingAttachment(false);
    }
  };

  const handleDeleteAttachmentItem = async (item) => {
    if (mode === 'add' || item.localId) {
      setStagedAttachments((prev) => {
        prev.forEach((s) => {
          if (s.localId === item.localId && s.previewUrl) {
            URL.revokeObjectURL(s.previewUrl);
          }
        });
        return prev.filter((s) => s.localId !== item.localId);
      });
      setConfirmDeleteAttachmentId(null);
      return;
    }

    if (!form.ldgno) return;
    try {
      const res = await deleteEmployeeAttachment(form.ldgno, item.id);
      setConfirmDeleteAttachmentId(null);
      setAttachments((prev) => prev.filter((a) => a.id !== item.id));
      setEmployees((prev) =>
        prev.map((emp) =>
          emp.ldgno === form.ldgno
            ? { ...emp, attachments_count: res.attachments_count }
            : emp
        )
      );
      showSuccess(`Removed attachment "${item.description}".`);
    } catch (err) {
      setConfirmDeleteAttachmentId(null);
      showError(err.message || 'Failed to delete attachment.');
    }
  };

  const handleOpenAttachmentPreview = (item) => {
    if (item.localId) {
      setPreviewAttachment({
        ...item,
        isLocal: true,
        viewUrl: item.previewUrl,
        downloadUrl: item.previewUrl,
      });
      return;
    }
    const resolvedLdgno = resolveAttachmentLdgno(item, form.ldgno);
    const viewUrl = getEmployeeAttachmentUrl(resolvedLdgno, item.id, false);
    const downloadUrl = getEmployeeAttachmentUrl(resolvedLdgno, item.id, true);
    if (!resolvedLdgno || !viewUrl) {
      showError('Unable to open attachment: missing valid employee ID.');
      return;
    }
    setPreviewAttachment({
      ...item,
      ldgno: resolvedLdgno,
      isLocal: false,
      viewUrl,
      downloadUrl,
    });
  };

  const handleSalaryPdfFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (salaryPdfInputRef.current) salaryPdfInputRef.current.value = '';
    if (!file) return;
    setParsingSalaryPdf(true);
    setBanner(null);
    try {
      const parsed = await parseSalaryPdf(file);
      const existing = await checkExistingSalaryImport({
        month_year: parsed.month_label,
        company_id: activeCompany?.id || null,
      }).catch(() => ({ has_existing: false, existing_count: 0 }));

      if (existing?.has_existing && existing.existing_count > 0) {
        setPendingPdfReplace({
          parsed,
          existingCount: existing.existing_count,
        });
      } else {
        setReplaceExistingPdf(false);
        setSalaryPdfPreview(parsed);
      }
    } catch (err) {
      showError(err.message || 'Failed to parse salary register PDF.');
    } finally {
      setParsingSalaryPdf(false);
    }
  };

  const handleConfirmSalaryPdfImport = async (reviewedRows) => {
    if (!salaryPdfPreview || importingSalaryPdf) return;
    setImportingSalaryPdf(true);
    setBanner(null);
    try {
      const res = await importSalaryPdf({
        file_name: salaryPdfPreview.file_name,
        month_label: salaryPdfPreview.month_label,
        emthyr: salaryPdfPreview.emthyr,
        payment_date: salaryPdfPreview.payment_date,
        working_days: salaryPdfPreview.working_days,
        replace_existing: replaceExistingPdf,
        rows: reviewedRows,
      });
      setSalaryPdfPreview(null);
      setReplaceExistingPdf(false);
      setSalaryRefreshKey((k) => k + 1);
      if (form.ldgno) {
        await loadEmployee(form.ldgno, mode);
      }
      showSuccess(
        `Imported ${res.month_label}: ${res.inserted_count} inserted, ${res.updated_count} updated, ${res.skipped_unmatched_count} skipped.`
      );
    } catch (err) {
      showError(err.message || 'Failed to import salary register rows.');
    } finally {
      setImportingSalaryPdf(false);
    }
  };

  const empListNav = useKeyboardListNavigation({
    itemsCount: employees.length,
    onIndexChange: (idx) => {
      const target = employees[idx];
      if (target && target.ldgno !== form.ldgno) {
        handleSelectEmployee(target.ldgno);
      }
    },
  });

  const handleLogout = useCallback(() => {
    clearAuthToken();
    setCurrentUser(null);
    setEmployees([]);
    setSalaryHistory([]);
    setBanner(null);
  }, []);

  const isDailyWages = form.salarytype === 'DAILY WAGES';
  const isCashMode = form.paymode !== 'BANK';
  const hasSelected = Boolean(form.ldgno);

  if (authChecking) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <div className="rounded-xl bg-white border border-slate-200 px-6 py-4 text-sm text-slate-600 shadow-xs">
          Checking session...
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <LoginView
        onLoginSuccess={(user) => {
          setCurrentUser(user);
          setAuthChecking(false);
        }}
      />
    );
  }

  return (
    <div className="h-screen overflow-hidden bg-slate-100 text-slate-900 flex flex-col">
      {/* Hidden shared PDF input for Salary Register import */}
      <input
        ref={salaryPdfInputRef}
        type="file"
        accept=".pdf,application/pdf"
        onChange={handleSalaryPdfFileChange}
        className="hidden"
      />

      {/* Top Application Bar */}
      <header className="shrink-0 bg-white border-b border-slate-200 px-4 sm:px-5 py-2.5 grid grid-cols-1 md:grid-cols-[auto_1fr_auto] items-center gap-3 shadow-xs print:hidden">
        {/* Left: Sidebar Toggle + Compact App Title */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setSidebarOpen((open) => !open)}
            aria-label="Toggle navigation sidebar"
            title="Toggle sidebar"
            className="p-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition cursor-pointer"
          >
            <Menu className="w-4 h-4" />
          </button>
          <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shadow-xs shrink-0">
            <Users className="w-4 h-4" />
          </div>
          <div>
            <h1 className="text-sm font-bold text-slate-900 leading-tight">
              Employee Payroll
            </h1>
            <p className="text-[11px] text-slate-500 leading-tight">
              Payroll &amp; Statutory ERP
            </p>
          </div>
        </div>

        {/* Center: Larger Active Company Name + Active FY + Switcher */}
        <div className="flex flex-col items-center justify-center text-center min-w-0">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <span className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 truncate max-w-[460px]">
              {activeCompany?.company_name || 'No Active Company'}
            </span>
            <span className="inline-flex items-center rounded-md bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-xs font-bold text-indigo-700 whitespace-nowrap">
              {activeFyLabel}
            </span>
            <select
              id="active-company-select"
              aria-label="Active Company"
              disabled={!canModify}
              value={activeCompany?.id || ''}
              onChange={async (e) => {
                const nextId = Number(e.target.value);
                if (!nextId) return;
                try {
                  await activateCompany(nextId);
                  await refreshCompanies();
                  const chosen = companies.find((c) => c.id === nextId);
                  showSuccess(`Active company switched to ${chosen?.company_name || nextId}.`);
                } catch (err) {
                  showError(err.message || 'Failed to switch active company.');
                }
              }}
              className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 max-w-[200px] focus:border-indigo-500 focus:bg-white focus:outline-none"
            >
              {companies.length === 0 ? (
                <option value="">No company configured</option>
              ) : (
                companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.company_name}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        {/* Right: Company Profile Settings */}
        <div className="flex items-center justify-end gap-2 text-xs text-slate-500">
          {canModify && (
            <button
              type="button"
              onClick={() => setCompanyModalOpen(true)}
              aria-label="Company Profile Settings"
              title="Company Profile Settings"
              className="p-2 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 hover:text-indigo-700 transition cursor-pointer"
            >
              <Settings className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* Main Layout: Fixed Left Navigation Sidebar + Scrollable Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {sidebarOpen && (
          <nav
            aria-label="Payroll Dashboard Navigation"
            onClick={(e) => {
              if (
                e.target.closest('button') &&
                !e.target.closest('[data-more-menu]') &&
                typeof window !== 'undefined' &&
                window.innerWidth < 768
              ) {
                setSidebarOpen(false);
              }
            }}
            className="w-60 shrink-0 bg-white border-r border-slate-200 p-3 flex flex-col justify-between gap-3 print:hidden"
          >
            <div className="flex-1 min-h-0 overflow-y-auto modern-scroll space-y-4">
            <div>
              <div className="px-2.5 py-1.5 flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                <LayoutDashboard className="w-3.5 h-3.5" />
                Dashboard
              </div>
              <div className="mt-1 space-y-1">
                {hasModule('employee_details') && (
                  <button
                    type="button"
                    onClick={() => setActiveSection('employees')}
                    className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold transition cursor-pointer ${
                      activeSection === 'employees'
                        ? 'bg-indigo-50 text-indigo-700 border border-indigo-200/80'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Users className="w-4 h-4 shrink-0" />
                    Employee Details
                  </button>
                )}
                {hasModule('salary_details') && (
                  <button
                    type="button"
                    onClick={() => setActiveSection('salary')}
                    className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold transition cursor-pointer ${
                      activeSection === 'salary'
                        ? 'bg-indigo-50 text-indigo-700 border border-indigo-200/80'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <FileSpreadsheet className="w-4 h-4 shrink-0" />
                    Salary Details
                  </button>
                )}
                {hasModule('daily_attendance') && (
                  <button
                    type="button"
                    onClick={() => setActiveSection('attendance')}
                    className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold transition cursor-pointer ${
                      activeSection === 'attendance'
                        ? 'bg-indigo-50 text-indigo-700 border border-indigo-200/80'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Calendar className="w-4 h-4 shrink-0" />
                    Daily Attendance
                  </button>
                )}
                {hasModule('item_job_rates') && (
                  <button
                    type="button"
                    onClick={() => setActiveSection('items')}
                    className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold transition cursor-pointer ${
                      activeSection === 'items'
                        ? 'bg-indigo-50 text-indigo-700 border border-indigo-200/80'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Wrench className="w-4 h-4 shrink-0" />
                    Item &amp; Job Rates
                  </button>
                )}
              </div>
            </div>

            {(hasModule('monthly_slips') ||
              hasModule('statutory_reports') ||
              hasModule('wage_register')) && (
              <div className="pt-2 border-t border-slate-200">
                <div className="px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Reports
                </div>
                <div className="mt-1 space-y-1">
                  {hasModule('monthly_slips') && (
                    <button
                      type="button"
                      onClick={() => setSlipFilter({ ldgno: null, month_year: '' })}
                      className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                    >
                      <Printer className="w-4 h-4 text-indigo-600 shrink-0" />
                      Monthly Slips
                    </button>
                  )}
                  {hasModule('statutory_reports') && (
                    <button
                      type="button"
                      onClick={() => setStatutoryModalOpen(true)}
                      className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                    >
                      <FileText className="w-4 h-4 text-emerald-600 shrink-0" />
                      Statutory Reports
                    </button>
                  )}
                  {hasModule('wage_register') && (
                    <button
                      type="button"
                      onClick={() => setWageRegisterState({ previewOverride: null })}
                      className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                    >
                      <FileSpreadsheet className="w-4 h-4 text-slate-600 shrink-0" />
                      Wage Register (Form-1/13)
                    </button>
                  )}
                </div>
              </div>
            )}
            </div>

            {/* Bottom-Left Collapsed More Menu */}
            <div className="shrink-0 pt-3 border-t border-slate-200 text-xs text-slate-600">
              <div ref={moreMenuRef} data-more-menu="true" className="relative inline-block">
                {moreMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Session and admin actions"
                    className="absolute bottom-full left-0 mb-2 z-50 w-52 rounded-xl border border-slate-200 bg-white p-2 shadow-xl space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-800 min-w-0">
                        <User className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{currentUser.username}</span>
                      </span>
                      <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white uppercase shrink-0">
                        {isAdmin ? 'Admin' : 'User'}
                      </span>
                    </div>
                    <div className="border-t border-slate-100 pt-1 space-y-1">
                      {isAdmin && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMoreMenuOpen(false);
                            setUserMgmtOpen(true);
                          }}
                          className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 transition cursor-pointer text-left"
                        >
                          <UserCog className="w-3.5 h-3.5 shrink-0" />
                          User Rights
                        </button>
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          setChangeCredsOpen(true);
                        }}
                        className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition cursor-pointer text-left"
                      >
                        <KeyRound className="w-3.5 h-3.5 shrink-0" />
                        Credentials
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          handleLogout();
                        }}
                        className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 transition cursor-pointer text-left"
                      >
                        <LogOut className="w-3.5 h-3.5 shrink-0" />
                        Logout
                      </button>
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={moreMenuOpen}
                  onClick={() => setMoreMenuOpen((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition cursor-pointer touch-manipulation ${
                    moreMenuOpen
                      ? 'border-indigo-300 bg-indigo-50 text-indigo-700 shadow-sm'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Menu className="w-3.5 h-3.5" />
                  <span>More</span>
                </button>
              </div>
            </div>
          </nav>
        )}

        <div className="flex-1 min-w-0 min-h-0 overflow-y-auto modern-scroll">
          {activeSection === 'items' ? (
            <div className="w-full max-w-none px-2 sm:px-3 py-3">
              <ItemJobRateView currentUser={currentUser} />
            </div>
          ) : activeSection === 'attendance' ? (
            <div className="w-full max-w-none px-2 sm:px-3 py-3">
              <DailyAttendanceView
                activeCompany={activeCompany}
                currentUser={currentUser}
                onPushToSalaryPreview={(preview) => {
                  setSheetInitialPreview(preview);
                  setSheetImportOpen(true);
                }}
              />
            </div>
          ) : activeSection === 'salary' ? (
            <div className="h-[calc(100vh-64px)] flex flex-col overflow-hidden w-full max-w-none px-2 sm:px-3 py-3 gap-3">
              {banner && (
                <div
                  role="status"
                  className={`shrink-0 rounded-xl border px-4 py-3 text-xs flex items-center justify-between gap-3 ${
                    banner.type === 'error'
                      ? 'bg-rose-50 border-rose-200 text-rose-800'
                      : banner.type === 'success'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-sky-50 border-sky-200 text-sky-800'
                  }`}
                >
                  <span>{banner.message}</span>
                  <button
                    type="button"
                    onClick={() => setBanner(null)}
                    className="p-0.5 rounded hover:bg-black/5 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              <SalaryDetailsView
                activeCompany={activeCompany}
                refreshKey={salaryRefreshKey}
                parsingSalaryPdf={parsingSalaryPdf}
                onUploadSalaryPdf={() => salaryPdfInputRef.current?.click()}
                onImportSalarySheet={() => {
                  setSheetInitialPreview(null);
                  setSheetImportOpen(true);
                }}
                onPrintWageRegister={() => setWageRegisterState({ previewOverride: null })}
                onPrintSlip={(slip) =>
                  setSlipFilter({
                    ldgno: slip.ldgno,
                    month_year: slip.month_year,
                  })
                }
                onPrintMonthlySlips={(monthYear) =>
                  setSlipFilter({
                    ldgno: null,
                    month_year: monthYear || '',
                  })
                }
                onOpenEmployee={async (ldgno) => {
                  setActiveSection('employees');
                  await loadEmployee(ldgno, 'view');
                }}
              />
            </div>
          ) : (
            /* Split-Pane Employee Details Workspace */
            <div className="w-full max-w-none px-2 sm:px-3 py-3 grid grid-cols-1 lg:grid-cols-[320px_1fr] xl:grid-cols-[350px_1fr] gap-4 items-start">
        {/* LEFT RAIL: Searchable Employee Directory */}
        <aside className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden flex flex-col lg:sticky lg:top-4 lg:max-h-[calc(100vh-110px)]">
          <div className="p-3.5 border-b border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Employees
                </span>
                <span className="rounded-full bg-indigo-50 text-indigo-700 px-2 py-0.5 text-xs font-semibold">
                  {employees.length}
                </span>
              </div>
              <button
                type="button"
                onClick={() => refreshList(searchQuery)}
                disabled={loadingList}
                className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                title="Refresh employee list"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search EMP code, name, role..."
                className="w-full rounded-lg border border-slate-300 bg-slate-50 pl-9 pr-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
          </div>

          <div
            tabIndex={0}
            onKeyDown={empListNav.handleContainerKeyDown}
            className="flex-1 overflow-y-auto modern-scroll divide-y divide-slate-100 max-h-[360px] lg:max-h-none focus:outline-none"
          >
            {loadingList && employees.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">Loading employees...</div>
            ) : employees.length === 0 ? (
              <div className="p-6 text-center space-y-2">
                <p className="text-sm font-medium text-slate-700">No employees found</p>
                <p className="text-xs text-slate-500">
                  Click <strong>Add</strong> to create your first standalone employee record.
                </p>
              </div>
            ) : (
              employees.map((item, idx) => {
                const isSelected = form.ldgno === item.ldgno && mode !== 'add';
                const isKeyActive = empListNav.activeIndex === idx;
                return (
                  <button
                    key={item.ldgno}
                    ref={empListNav.registerRowRef(idx)}
                    type="button"
                    onClick={() => {
                      empListNav.setActiveIndex(idx);
                      handleSelectEmployee(item.ldgno);
                    }}
                    className={`w-full text-left px-3.5 py-3 transition cursor-pointer flex items-start justify-between gap-2.5 ${
                      isSelected
                        ? 'bg-indigo-50/90 border-l-4 border-l-indigo-600'
                        : isKeyActive
                          ? `${KEYBOARD_HIGHLIGHT_ROW_CLASS} border-l-4 border-l-blue-500`
                          : 'hover:bg-slate-50 border-l-4 border-l-transparent'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      {item.has_photo ? (
                        <img
                          src={getEmployeePhotoUrl(item.ldgno, photoCacheKey)}
                          alt={item.empname || item.ldgname}
                          className="w-10 h-10 rounded-full object-cover object-top border border-slate-200 shrink-0 bg-slate-100"
                        />
                      ) : (
                        <div
                          className={`w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold shrink-0 border ${
                            isSelected
                              ? 'bg-indigo-100 text-indigo-700 border-indigo-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          {getInitials(item.empname || item.ldgname)}
                        </div>
                      )}
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-mono font-semibold ${
                              isSelected
                                ? 'bg-indigo-600 text-white'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {item.uniqid}
                          </span>
                          {item.resigndt ? (
                            <span className="rounded bg-amber-100 text-amber-800 px-1.5 py-0.5 text-[10px] font-semibold">
                              Resigned
                            </span>
                          ) : null}
                        </div>
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {item.empname || item.ldgname}
                        </p>
                        <p className="text-xs text-slate-500 truncate">
                          {[item.desig, item.city].filter(Boolean).join(' • ') || 'No designation'}
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-xs font-semibold text-slate-900 tabular-nums">
                        {canViewSalary ? `₹${fmtCurrency(item.total_salary)}` : '—'}
                      </p>
                      <p className="text-[11px] text-slate-400 uppercase">{item.salarytype}</p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* RIGHT PANE: Toolbar + Structured Form & History */}
        <main className="space-y-4 min-w-0">
          {/* Action Control Header */}
          <section className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      mode === 'add'
                        ? 'bg-emerald-100 text-emerald-800'
                        : mode === 'edit'
                          ? 'bg-indigo-100 text-indigo-800'
                          : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {mode === 'add'
                      ? 'Adding New Employee'
                      : mode === 'edit'
                        ? 'Editing Employee'
                        : 'Viewing Record'}
                  </span>
                  {form.uniqid ? (
                    <span className="font-mono text-xs font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                      {form.uniqid}
                    </span>
                  ) : null}
                  {isDirty ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-800 px-2.5 py-0.5 text-xs font-medium">
                      Unsaved changes
                    </span>
                  ) : null}
                </div>
                <h2 className="text-lg font-bold text-slate-900 mt-1 truncate">
                  {mode === 'add'
                    ? form.empname.trim() || 'New Standalone Employee'
                    : form.empname.trim() || 'Select an employee or click Add'}
                </h2>
              </div>

              {/* Employee Record Action Bar */}
              <div className="flex flex-wrap items-center gap-2">
                {mode === 'view' ? (
                  <>
                    {canModify && (
                      <button
                        type="button"
                        onClick={handleAddClick}
                        disabled={saving}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none transition cursor-pointer disabled:cursor-not-allowed"
                      >
                        <Plus className="w-4 h-4" />
                        Add
                      </button>
                    )}

                    {canModify && (
                      <button
                        type="button"
                        onClick={handleEditClick}
                        disabled={saving || !hasSelected}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none transition cursor-pointer disabled:cursor-not-allowed"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Edit
                      </button>
                    )}

                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => {
                          setPendingAction(null);
                          setConfirmDeleteOpen((prev) => !prev);
                        }}
                        disabled={saving || !hasSelected}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 transition cursor-pointer disabled:cursor-not-allowed"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
                      </button>
                    )}
                  </>
                ) : mode === 'edit' ? (
                  <>
                    <button
                      type="button"
                      onClick={handleSave}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50 transition cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {saving ? 'Updating...' : 'Update'}
                    </button>

                    <button
                      type="button"
                      onClick={handleCancelForm}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      Cancel Edit
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={handleSave}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50 transition cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {saving ? 'Saving...' : 'Save'}
                    </button>

                    <button
                      type="button"
                      onClick={handleCancelForm}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      Cancel
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Inline Delete Confirmation */}
            {confirmDeleteOpen && hasSelected && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-rose-900">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>
                    Delete <strong>{form.uniqid}</strong> ({form.empname})? This permanently
                    removes the employee record from <code className="font-mono">empmaster</code>.
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteOpen(false)}
                    disabled={saving}
                    className="rounded-md border border-rose-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmDelete}
                    disabled={saving}
                    className="rounded-md bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 cursor-pointer"
                  >
                    {saving ? 'Deleting...' : 'Confirm Delete'}
                  </button>
                </div>
              </div>
            )}

            {/* Inline Unsaved-Changes Guard */}
            {pendingAction && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-amber-900">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    You have unsaved changes. Are you sure you want to {pendingAction.label}?
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPendingAction(null)}
                    className="rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Keep Editing
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const fn = pendingAction.onProceed;
                      setPendingAction(null);
                      fn();
                    }}
                    className="rounded-md bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
                  >
                    Discard &amp; Continue
                  </button>
                </div>
              </div>
            )}

            {/* Inline Status / Validation Banner */}
            {banner && (
              <div
                className={`rounded-lg border px-4 py-2.5 flex items-center justify-between gap-3 text-xs ${
                  banner.type === 'error'
                    ? 'border-rose-200 bg-rose-50 text-rose-800'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                }`}
              >
                <div className="flex items-center gap-2">
                  {banner.type === 'error' ? (
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  )}
                  <span className="font-medium">{banner.message}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setBanner(null)}
                  className="p-0.5 rounded hover:bg-black/5 cursor-pointer"
                  aria-label="Dismiss alert"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </section>

          {/* Compensation Summary KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-xs">
              <p className="text-[11px] font-medium text-slate-500 uppercase tracking-wide">
                {isDailyWages ? 'Daily Rate' : 'Base Salary'}
              </p>
              <p className="text-lg font-bold text-slate-900 mt-0.5 tabular-nums">
                ₹{fmtCurrency(isDailyWages ? form.rate : form.salaryamt)}
              </p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-xs">
              <p className="text-[11px] font-medium text-slate-500 uppercase tracking-wide">
                Total Salary
              </p>
              <p className="text-lg font-bold text-indigo-700 mt-0.5 tabular-nums">
                ₹{fmtCurrency(totalSalary)}
              </p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-xs">
              <p className="text-[11px] font-medium text-slate-500 uppercase tracking-wide">
                26-Day Gross Rate
              </p>
              <p className="text-lg font-bold text-slate-900 mt-0.5 tabular-nums">
                ₹{fmtCurrency(grossDailyRate)}
              </p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-xs">
              <p className="text-[11px] font-medium text-slate-500 uppercase tracking-wide">
                Cl. Loan Balance
              </p>
              <p className="text-lg font-bold text-slate-900 mt-0.5 tabular-nums">
                ₹{fmtCurrency(clLoan)}
              </p>
            </div>
          </div>

          {/* Tabbed Form Card */}
          <form
            onSubmit={handleSave}
            className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden"
          >
            {/* Tabs Header */}
            <div className="border-b border-slate-200 bg-slate-50/70 px-4 flex flex-wrap gap-1">
              {[
                { id: 'profile', label: 'Personal & Address', icon: User },
                { id: 'salary', label: 'Salary & 26-Day Rates', icon: IndianRupee },
                { id: 'statutory', label: 'Statutory & EPF', icon: ShieldCheck },
                {
                  id: 'attachments',
                  label: `Attachments (${mode === 'add' ? stagedAttachments.length : attachments.length})`,
                  icon: Paperclip,
                },
                {
                  id: 'history',
                  label: `Salary History (${salaryHistory.length})`,
                  icon: History,
                },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`inline-flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 transition cursor-pointer ${
                      active
                        ? 'border-indigo-600 text-indigo-700 bg-white'
                        : 'border-transparent text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {loadingDetail ? (
              <div className="p-10 text-center text-sm text-slate-500">
                Loading employee details...
              </div>
            ) : (
              <div className="p-5">
                {/* TAB 1: PERSONAL & ADDRESS */}
                {activeTab === 'profile' && (
                  <div className="space-y-6">
                    {/* Identity & Passport Photo Card */}
                    <div className="flex flex-col md:flex-row gap-5 items-start">
                      {/* Passport-Size Portrait Frame (35:45 aspect ratio) */}
                      <div className="w-full md:w-[196px] shrink-0 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 flex flex-col items-center text-center space-y-2.5">
                        <div
                          onDragOver={(e) => {
                            if (isFormLocked) return;
                            e.preventDefault();
                            setPhotoDragActive(true);
                          }}
                          onDragLeave={() => setPhotoDragActive(false)}
                          onDrop={(e) => {
                            e.preventDefault();
                            setPhotoDragActive(false);
                            if (isFormLocked) return;
                            const dropped = e.dataTransfer?.files?.[0];
                            if (dropped) handlePhotoSelected(dropped);
                          }}
                          className={`relative w-28 h-36 rounded-lg overflow-hidden border-2 bg-white shadow-xs flex items-center justify-center transition ${
                            photoDragActive
                              ? 'border-indigo-500 ring-4 ring-indigo-500/20'
                              : 'border-slate-300'
                          }`}
                        >
                          {(() => {
                            const activePhotoSrc = photoState.previewUrl
                              ? photoState.previewUrl
                              : !photoState.removeRequested && hasServerPhoto && form.ldgno
                                ? getEmployeePhotoUrl(form.ldgno, photoCacheKey)
                                : null;

                            if (activePhotoSrc) {
                              return (
                                <img
                                  src={activePhotoSrc}
                                  alt={form.empname || 'Employee passport photo'}
                                  className="w-full h-full object-cover object-top"
                                />
                              );
                            }
                            return (
                              <div className="flex flex-col items-center justify-center px-2 text-slate-400">
                                <Camera className="w-7 h-7 mb-1.5 text-slate-300" />
                                <span className="text-[11px] font-medium text-slate-500">
                                  Passport Photo
                                </span>
                                <span className="text-[10px] text-slate-400">35 × 45 mm</span>
                              </div>
                            );
                          })()}
                        </div>

                        <div className="space-y-0.5">
                          <p className="text-[11px] font-semibold text-slate-700">
                            Passport Portrait (35:45)
                          </p>
                          <p className="text-[10px] text-slate-500">
                            JPG, PNG, WebP • Max 2 MB
                          </p>
                        </div>

                        <input
                          ref={photoInputRef}
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          disabled={isFormLocked}
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) handlePhotoSelected(file);
                          }}
                          className="hidden"
                        />

                        <div className="w-full flex flex-col gap-1.5 pt-0.5">
                          <button
                            type="button"
                            disabled={isFormLocked || saving}
                            onClick={() => photoInputRef.current?.click()}
                            className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 transition cursor-pointer disabled:cursor-not-allowed"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            {photoState.previewUrl || (!photoState.removeRequested && hasServerPhoto)
                              ? 'Change Photo'
                              : 'Upload Photo'}
                          </button>

                          <button
                            type="button"
                            disabled={
                              isFormLocked ||
                              saving ||
                              (!photoState.previewUrl &&
                                (photoState.removeRequested || !hasServerPhoto))
                            }
                            onClick={handleRemovePhotoClick}
                            className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 transition cursor-pointer disabled:cursor-not-allowed"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Remove Photo
                          </button>
                        </div>
                      </div>

                      {/* Identity Fields */}
                      <div className="flex-1 w-full grid grid-cols-1 md:grid-cols-12 gap-4">
                      <div className="md:col-span-3">
                        <label
                          htmlFor="field-uniqid"
                          className="flex items-center gap-1.5 text-xs font-medium text-slate-700 mb-1"
                        >
                          <Lock className="w-3 h-3 text-slate-400" />
                          Employee Code (uniqid)
                        </label>
                        <input
                          id="field-uniqid"
                          type="text"
                          readOnly
                          disabled
                          tabIndex={-1}
                          value={form.uniqid}
                          placeholder="Auto on Add"
                          className="w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-sm font-mono font-semibold text-slate-600 cursor-not-allowed"
                        />
                      </div>

                      <div className="md:col-span-5">
                        <label
                          htmlFor="field-empname"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Employee Full Name <span className="text-rose-500">*</span>
                        </label>
                        <input
                          ref={registerRef('empname')}
                          id="field-empname"
                          type="text"
                          disabled={isFormLocked}
                          value={form.empname}
                          onChange={(e) => handleEmpNameChange(e.target.value)}
                          placeholder="Enter full name"
                          className={inputBaseClass}
                        />
                      </div>

                      <div className="md:col-span-4 relative">
                        {showGujaratiName || Boolean(form.empgujname.trim()) ? (
                          <>
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <label
                                htmlFor="field-empgujname"
                                className="block text-xs font-medium text-slate-700"
                              >
                                Gujarati Name
                              </label>
                              <div className="flex items-center gap-1">
                                {!isFormLocked && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setGujKeyboardOpen((prev) => !prev);
                                      setTimeout(() => {
                                        fieldRefs.current.empgujname?.focus();
                                      }, 0);
                                    }}
                                    title="Toggle on-screen Gujarati Virtual Keyboard"
                                    className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold transition cursor-pointer ${
                                      gujKeyboardOpen
                                        ? 'bg-indigo-600 text-white'
                                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                    }`}
                                  >
                                    <Keyboard className="w-2.5 h-2.5" />
                                    Keyboard
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={isFormLocked || !form.empname.trim()}
                                  onClick={handleSyncGujFromEnglish}
                                  title="Re-generate Gujarati Name from English Name"
                                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 disabled:bg-transparent disabled:text-slate-400 transition cursor-pointer disabled:cursor-not-allowed"
                                >
                                  <RefreshCw className="w-2.5 h-2.5" />
                                  Re-sync
                                </button>
                              </div>
                            </div>
                            <input
                              ref={registerRef('empgujname')}
                              id="field-empgujname"
                              lang="gu"
                              type="text"
                              disabled={isFormLocked}
                              value={form.empgujname}
                              onChange={handleGujNameChange}
                              placeholder="ગુજરાતી નામ"
                              style={{ fontFamily: "'Noto Sans Gujarati', 'Shruti', sans-serif" }}
                              className={inputBaseClass}
                            />
                            <GujaratiKeyboardPopover
                              open={gujKeyboardOpen && !isFormLocked}
                              onClose={() => setGujKeyboardOpen(false)}
                              onInsert={handleGujVirtualInsert}
                              onBackspace={handleGujVirtualBackspace}
                              onClear={handleGujVirtualClear}
                            />
                          </>
                        ) : (
                          <>
                            <span className="block text-xs font-medium text-slate-700 mb-1">
                              Gujarati Name
                            </span>
                            <button
                              type="button"
                              disabled={isFormLocked || !form.empname.trim()}
                              onClick={handleSyncGujFromEnglish}
                              title="Convert English Employee Full Name into Gujarati script"
                              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-100 disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 transition cursor-pointer disabled:cursor-not-allowed"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              Sync from English
                            </button>
                          </>
                        )}
                      </div>

                      <div className="md:col-span-6">
                        <label
                          htmlFor="field-fathername"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Father&apos;s / Husband&apos;s Name
                        </label>
                        <input
                          id="field-fathername"
                          type="text"
                          disabled={isFormLocked}
                          value={form.fathername}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, fathername: e.target.value }))
                          }
                          className={inputBaseClass}
                        />
                      </div>

                      <div className="md:col-span-3">
                        <label
                          htmlFor="field-desig"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Designation
                        </label>
                        <input
                          id="field-desig"
                          type="text"
                          list="desig-list"
                          disabled={isFormLocked}
                          value={form.desig}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, desig: e.target.value }))
                          }
                          className={inputBaseClass}
                        />
                        <datalist id="desig-list">
                          {meta.designations.map((d) => (
                            <option key={d} value={d} />
                          ))}
                        </datalist>
                      </div>

                      <div className="md:col-span-3">
                        <label
                          htmlFor="field-joindate"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Date of Joining
                        </label>
                        <DateMaskInput
                          id="field-joindate"
                          disabled={isFormLocked}
                          value={form.joindate}
                          onChange={(iso) =>
                            setForm((prev) => ({ ...prev, joindate: iso }))
                          }
                          className={inputBaseClass}
                        />
                      </div>

                      <div className="md:col-span-6">
                        <label
                          htmlFor="field-ldgmailadd"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Residential / Mailing Address
                        </label>
                        <textarea
                          id="field-ldgmailadd"
                          rows={3}
                          disabled={isFormLocked}
                          value={form.ldgmailadd}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, ldgmailadd: e.target.value }))
                          }
                          className={`${inputBaseClass} resize-none`}
                        />
                      </div>

                      <div className="md:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label
                            htmlFor="field-city"
                            className="block text-xs font-medium text-slate-700 mb-1"
                          >
                            City
                          </label>
                          <input
                            id="field-city"
                            type="text"
                            disabled={isFormLocked}
                            value={form.city}
                            onChange={(e) =>
                              setForm((prev) => ({ ...prev, city: e.target.value }))
                            }
                            className={inputBaseClass}
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="field-pin"
                            className="block text-xs font-medium text-slate-700 mb-1"
                          >
                            Pincode
                          </label>
                          <input
                            id="field-pin"
                            type="text"
                            maxLength={12}
                            disabled={isFormLocked}
                            value={form.pin}
                            onChange={(e) =>
                              setForm((prev) => ({ ...prev, pin: e.target.value }))
                            }
                            className={inputBaseClass}
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label
                            htmlFor="field-ldgpanno"
                            className="block text-xs font-medium text-slate-700 mb-1"
                          >
                            PAN No.
                          </label>
                          <input
                            id="field-ldgpanno"
                            type="text"
                            maxLength={20}
                            disabled={isFormLocked}
                            value={form.ldgpanno}
                            onChange={(e) =>
                              setForm((prev) => ({
                                ...prev,
                                ldgpanno: e.target.value.toUpperCase(),
                              }))
                            }
                            className={`${inputBaseClass} uppercase`}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                    {/* Demographics & Nominee */}
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-4">

                      <div className="md:col-span-3">
                        <label
                          htmlFor="field-birthdate"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Birth Date
                        </label>
                        <DateMaskInput
                          ref={registerRef('birthdate')}
                          id="field-birthdate"
                          disabled={isFormLocked}
                          value={form.birthdate}
                          onChange={handleBirthDateChange}
                          className={inputBaseClass}
                        />
                      </div>

                      <div className="md:col-span-2">
                        <label
                          htmlFor="field-age"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Age <span className="text-rose-500">*</span>
                        </label>
                        <input
                          ref={registerRef('age')}
                          id="field-age"
                          type="text"
                          inputMode="numeric"
                          maxLength={3}
                          disabled={isFormLocked}
                          value={form.age}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              age: e.target.value.replace(/[^0-9]/g, ''),
                            }))
                          }
                          className={inputRightClass}
                        />
                      </div>

                      <div className="md:col-span-2">
                        <label
                          htmlFor="field-sex"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Sex
                        </label>
                        <select
                          id="field-sex"
                          disabled={isFormLocked}
                          value={form.sex}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, sex: e.target.value }))
                          }
                          className={inputBaseClass}
                        >
                          <option value="M">Male</option>
                          <option value="F">Female</option>
                        </select>
                      </div>

                      <div className="md:col-span-5">
                        <label
                          htmlFor="field-education"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Educational Qualification
                        </label>
                        <input
                          id="field-education"
                          type="text"
                          list="education-list"
                          disabled={isFormLocked}
                          value={form.education}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, education: e.target.value }))
                          }
                          className={inputBaseClass}
                        />
                        <datalist id="education-list">
                          {meta.educations.map((ed) => (
                            <option key={ed} value={ed} />
                          ))}
                        </datalist>
                      </div>

                      <div className="md:col-span-6">
                        <label
                          htmlFor="field-nominee"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Nominee Name
                        </label>
                        <input
                          id="field-nominee"
                          type="text"
                          disabled={isFormLocked}
                          value={form.nominee}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              nominee: e.target.value.toUpperCase(),
                            }))
                          }
                          className={`${inputBaseClass} uppercase`}
                        />
                      </div>

                      <div className="md:col-span-6">
                        <label
                          htmlFor="field-nomineerelation"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Relation With Nominee
                        </label>
                        <input
                          id="field-nomineerelation"
                          type="text"
                          list="relation-list"
                          disabled={isFormLocked}
                          value={form.nomineerelation}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              nomineerelation: e.target.value.toUpperCase(),
                            }))
                          }
                          className={`${inputBaseClass} uppercase`}
                        />
                        <datalist id="relation-list">
                          {meta.nominee_relations.map((r) => (
                            <option key={r} value={r} />
                          ))}
                        </datalist>
                      </div>
                    </div>

                    {/* Disabled Department & Category Notice Block */}
                    <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3.5 space-y-3">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                          <Building2 className="w-3.5 h-3.5 text-slate-400" />
                          Department &amp; Category
                        </span>
                        <span className="text-[11px] text-slate-500">
                          Disabled for now — not required to save standalone records
                        </span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label
                            htmlFor="field-empdept"
                            className="block text-xs font-medium text-slate-500 mb-1"
                          >
                            Department (Disabled)
                          </label>
                          <select
                            id="field-empdept"
                            disabled={true}
                            value={form.empdept}
                            onChange={(e) =>
                              setForm((prev) => ({ ...prev, empdept: e.target.value }))
                            }
                            className="w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-sm text-slate-400 cursor-not-allowed"
                          >
                            <option value="">-- Disabled for now --</option>
                            {meta.departments.map((d) => (
                              <option key={d.srno} value={String(d.srno)}>
                                {d.deptname}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label
                            htmlFor="field-category"
                            className="block text-xs font-medium text-slate-500 mb-1"
                          >
                            Category (Disabled)
                          </label>
                          <select
                            id="field-category"
                            disabled={true}
                            value={form.category}
                            onChange={(e) =>
                              setForm((prev) => ({ ...prev, category: e.target.value }))
                            }
                            className="w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-sm text-slate-400 cursor-not-allowed"
                          >
                            <option value="">-- Disabled for now --</option>
                            {meta.categories.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 2: SALARY & 26-DAY RATES */}
                {activeTab === 'salary' && !canViewSalary && !canViewRates && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800 flex items-center gap-2">
                    <Lock className="w-4 h-4 shrink-0" />
                    <span>
                      Salary and rate fields are hidden for your account (<code>can_view_salary</code> /{' '}
                      <code>can_view_rates</code> disabled).
                    </span>
                  </div>
                )}
                {activeTab === 'salary' && (canViewSalary || canViewRates) && (
                  <div className="space-y-6">
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                      <div>
                        <label
                          htmlFor="field-salarytype"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Salary Type
                        </label>
                        <select
                          ref={registerRef('salarytype')}
                          id="field-salarytype"
                          disabled={isFormLocked}
                          value={form.salarytype}
                          onChange={(e) => updateSalaryField('salarytype', e.target.value)}
                          className={inputBaseClass}
                        >
                          {SALARY_TYPES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="field-salaryamt"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Salary Rs. {!isDailyWages && <span className="text-rose-500">*</span>}
                        </label>
                        <input
                          ref={registerRef('salaryamt')}
                          id="field-salaryamt"
                          type="text"
                          inputMode="decimal"
                          disabled={isFormLocked || isDailyWages}
                          value={form.salaryamt}
                          onChange={(e) => updateSalaryField('salaryamt', e.target.value)}
                          className={inputRightClass}
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="field-rate"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          {isDailyWages ? 'Daily Rate (Roj / Day)' : `Daily Rate (÷ ${workdays})`}{' '}
                          {isDailyWages && <span className="text-rose-500">*</span>}
                        </label>
                        <input
                          ref={registerRef('rate')}
                          id="field-rate"
                          type="text"
                          inputMode="decimal"
                          disabled={isFormLocked}
                          readOnly={!isDailyWages}
                          value={form.rate}
                          onChange={(e) => updateSalaryField('rate', e.target.value)}
                          className={inputRightClass}
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="field-tds_amt"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          TDS Amount
                        </label>
                        <input
                          id="field-tds_amt"
                          type="text"
                          inputMode="decimal"
                          disabled={isFormLocked}
                          value={form.tds_amt}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, tds_amt: e.target.value }))
                          }
                          className={inputRightClass}
                        />
                      </div>
                    </div>

                    {/* Allowances + 26-Day Rates */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4">
                      <div className="space-y-2">
                        <label htmlFor="field-hra" className="block text-xs font-semibold text-slate-700">
                          HRA &amp; 26-Day Rate
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            id="field-hra"
                            type="text"
                            inputMode="decimal"
                            disabled={isFormLocked}
                            value={form.hra}
                            onChange={(e) => updateSalaryField('hra', e.target.value)}
                            className={inputRightClass}
                            placeholder="Amount"
                          />
                          <input
                            id="field-hrarate"
                            type="text"
                            readOnly
                            disabled
                            tabIndex={-1}
                            value={form.hrarate}
                            title={`26-day HRA rate (÷ ${workdays})`}
                            className={inputRightClass}
                          />
                        </div>
                      </div>

                      <div className="space-y-2">
                        <label htmlFor="field-ca" className="block text-xs font-semibold text-slate-700">
                          Conveyance (C.A.) &amp; Rate
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            id="field-ca"
                            type="text"
                            inputMode="decimal"
                            disabled={isFormLocked}
                            value={form.ca}
                            onChange={(e) => updateSalaryField('ca', e.target.value)}
                            className={inputRightClass}
                            placeholder="Amount"
                          />
                          <input
                            id="field-carate"
                            type="text"
                            readOnly
                            disabled
                            tabIndex={-1}
                            value={form.carate}
                            title={`26-day C.A. rate (÷ ${workdays})`}
                            className={inputRightClass}
                          />
                        </div>
                      </div>

                      <div className="space-y-2">
                        <label htmlFor="field-ea" className="block text-xs font-semibold text-slate-700">
                          Education Allow. (E.A.) &amp; Rate
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            id="field-ea"
                            type="text"
                            inputMode="decimal"
                            disabled={isFormLocked}
                            value={form.ea}
                            onChange={(e) => updateSalaryField('ea', e.target.value)}
                            className={inputRightClass}
                            placeholder="Amount"
                          />
                          <input
                            id="field-earate"
                            type="text"
                            readOnly
                            disabled
                            tabIndex={-1}
                            value={form.earate}
                            title={`26-day E.A. rate (÷ ${workdays})`}
                            className={inputRightClass}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Bonus, Fuel, Loan & Banking */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                      <div>
                        <label
                          htmlFor="field-perbonus"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Performance Bonus
                        </label>
                        <input
                          id="field-perbonus"
                          type="text"
                          inputMode="decimal"
                          disabled={isFormLocked}
                          value={form.perbonus}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, perbonus: e.target.value }))
                          }
                          className={inputRightClass}
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="field-fuelallowance"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Fuel Allowance
                        </label>
                        <input
                          id="field-fuelallowance"
                          type="text"
                          inputMode="decimal"
                          disabled={isFormLocked}
                          value={form.fuelallowance}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, fuelallowance: e.target.value }))
                          }
                          className={inputRightClass}
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="field-loaninstpb"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Loan Inst. (Per. Bonus)
                        </label>
                        <input
                          id="field-loaninstpb"
                          type="text"
                          inputMode="decimal"
                          disabled={isFormLocked}
                          value={form.loaninstpb}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, loaninstpb: e.target.value }))
                          }
                          className={inputRightClass}
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="field-loaninst"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Loan Installment
                        </label>
                        <input
                          ref={registerRef('loaninst')}
                          id="field-loaninst"
                          type="text"
                          inputMode="decimal"
                          disabled={isFormLocked}
                          value={form.loaninst}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, loaninst: e.target.value }))
                          }
                          className={inputRightClass}
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="field-paymode"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Payment Mode
                        </label>
                        <select
                          id="field-paymode"
                          disabled={isFormLocked}
                          value={form.paymode}
                          onChange={(e) => handlePayModeChange(e.target.value)}
                          className={inputBaseClass}
                        >
                          <option value="CASH">Cash</option>
                          <option value="BANK">Bank</option>
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="field-bankaccno"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Bank A/c No. {!isCashMode && <span className="text-rose-500">*</span>}
                        </label>
                        <input
                          ref={registerRef('bankaccno')}
                          id="field-bankaccno"
                          type="text"
                          disabled={isFormLocked || isCashMode}
                          value={form.bankaccno}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, bankaccno: e.target.value }))
                          }
                          className={inputBaseClass}
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="field-bankaccopdt"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          A/c Opening Date
                        </label>
                        <DateMaskInput
                          id="field-bankaccopdt"
                          disabled={isFormLocked || isCashMode}
                          value={form.bankaccopdt}
                          onChange={(iso) =>
                            setForm((prev) => ({ ...prev, bankaccopdt: iso }))
                          }
                          className={inputBaseClass}
                        />
                      </div>

                      <div className="flex items-end pb-2 sm:col-span-2 md:col-span-3 flex-wrap gap-5">
                        <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-700 cursor-pointer">
                          <input
                            id="field-ot"
                            type="checkbox"
                            disabled={isFormLocked}
                            checked={form.ot}
                            onChange={(e) =>
                              setForm((prev) => ({ ...prev, ot: e.target.checked }))
                            }
                            className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                          />
                          Overtime Applicable
                        </label>
                        <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-700 cursor-pointer">
                          <input
                            id="field-overtime-enabled"
                            type="checkbox"
                            disabled={isFormLocked}
                            checked={Boolean(form.overtime_enabled)}
                            onChange={(e) =>
                              setForm((prev) => ({
                                ...prev,
                                overtime_enabled: e.target.checked,
                                ot: e.target.checked ? true : prev.ot,
                              }))
                            }
                            className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                          />
                          Enable Overtime
                        </label>
                        <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-700 cursor-pointer">
                          <input
                            id="field-contract-enabled"
                            type="checkbox"
                            disabled={isFormLocked}
                            checked={Boolean(form.contract_enabled)}
                            onChange={(e) =>
                              setForm((prev) => ({
                                ...prev,
                                contract_enabled: e.target.checked,
                              }))
                            }
                            className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                          />
                          Enable Contract
                        </label>
                        {(hasSelected || mode === 'add') && (
                          <button
                            type="button"
                            title={
                              isFormLocked || !canModify
                                ? 'View assigned Contract Items & Rates (click Edit to modify)'
                                : 'Manage assigned Contract Items & Rates'
                            }
                            onClick={() => setContractModalOpen(true)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 transition cursor-pointer"
                          >
                            <Wrench className="w-3.5 h-3.5" />
                            Contract Items ({(form.allowed_job_rate_ids || []).length} selected)
                          </button>
                        )}
                      </div>

                      <div className="sm:col-span-2 md:col-span-4">
                        <label
                          htmlFor="field-salaryname"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Salary Name (Register Match Name)
                        </label>
                        <input
                          id="field-salaryname"
                          type="text"
                          disabled={isFormLocked}
                          value={form.salaryname}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, salaryname: e.target.value }))
                          }
                          placeholder="Exact name as printed in Salary Register PDF (auto-matched on upload)"
                          className={inputBaseClass}
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 3: STATUTORY & EPF */}
                {activeTab === 'statutory' && (
                  <div className="space-y-6">
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                      <div>
                        <label htmlFor="field-pfno" className="block text-xs font-medium text-slate-700 mb-1">
                          P.F. No.
                        </label>
                        <input
                          id="field-pfno"
                          type="text"
                          disabled={isFormLocked}
                          value={form.pfno}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, pfno: e.target.value }))
                          }
                          className={inputBaseClass}
                        />
                      </div>

                      <div>
                        <label htmlFor="field-uanno" className="block text-xs font-medium text-slate-700 mb-1">
                          UAN No.
                        </label>
                        <input
                          id="field-uanno"
                          type="text"
                          disabled={isFormLocked}
                          value={form.uanno}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, uanno: e.target.value }))
                          }
                          placeholder="12-digit UAN"
                          className={inputBaseClass}
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="field-wagelimitforpf"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Salary Limit (for PF)
                        </label>
                        <input
                          ref={registerRef('wagelimitforpf')}
                          id="field-wagelimitforpf"
                          type="text"
                          inputMode="decimal"
                          disabled={isFormLocked}
                          value={form.wagelimitforpf}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, wagelimitforpf: e.target.value }))
                          }
                          className={inputRightClass}
                        />
                      </div>

                      <div>
                        <label htmlFor="field-esino" className="block text-xs font-medium text-slate-700 mb-1">
                          E.S.I. No.
                        </label>
                        <input
                          id="field-esino"
                          type="text"
                          disabled={isFormLocked}
                          value={form.esino}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, esino: e.target.value }))
                          }
                          className={inputBaseClass}
                        />
                      </div>

                      <div>
                        <label htmlFor="field-edlino" className="block text-xs font-medium text-slate-700 mb-1">
                          EDLI No.
                        </label>
                        <input
                          id="field-edlino"
                          type="text"
                          disabled={isFormLocked}
                          value={form.edlino}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, edlino: e.target.value }))
                          }
                          className={inputBaseClass}
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="field-bloodgroup"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Blood Group
                        </label>
                        <select
                          id="field-bloodgroup"
                          disabled={isFormLocked}
                          value={form.bloodgroup}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, bloodgroup: e.target.value }))
                          }
                          className={inputBaseClass}
                        >
                          {BLOOD_GROUPS.map((bg) => (
                            <option key={bg || 'empty'} value={bg}>
                              {bg || '-- Select --'}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="field-form24code"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Form 24 Code
                        </label>
                        <input
                          id="field-form24code"
                          type="text"
                          inputMode="numeric"
                          disabled={isFormLocked}
                          value={form.form24code}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              form24code: e.target.value.replace(/[^0-9]/g, ''),
                            }))
                          }
                          className={inputRightClass}
                        />
                      </div>

                      <div>
                        <label htmlFor="field-fileno" className="block text-xs font-medium text-slate-700 mb-1">
                          Card / File No.
                        </label>
                        <input
                          id="field-fileno"
                          type="text"
                          disabled={isFormLocked}
                          value={form.fileno}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, fileno: e.target.value }))
                          }
                          className={inputBaseClass}
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="field-dispeno"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Dispensary No.
                        </label>
                        <input
                          id="field-dispeno"
                          type="text"
                          disabled={isFormLocked}
                          value={form.dispeno}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, dispeno: e.target.value }))
                          }
                          className={inputBaseClass}
                        />
                      </div>

                      <div>
                        <label htmlFor="field-licno" className="block text-xs font-medium text-slate-700 mb-1">
                          LIC Policy No.
                        </label>
                        <input
                          id="field-licno"
                          type="text"
                          disabled={isFormLocked}
                          value={form.licno}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, licno: e.target.value }))
                          }
                          className={inputBaseClass}
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="field-licjoindt"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          LIC Join Date
                        </label>
                        <DateMaskInput
                          id="field-licjoindt"
                          disabled={isFormLocked}
                          value={form.licjoindt}
                          onChange={(iso) =>
                            setForm((prev) => ({ ...prev, licjoindt: iso }))
                          }
                          className={inputBaseClass}
                        />
                      </div>

                      <div>
                        <label htmlFor="field-unit" className="block text-xs font-medium text-slate-700 mb-1">
                          Unit
                        </label>
                        <select
                          id="field-unit"
                          disabled={isFormLocked}
                          value={form.unit}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, unit: e.target.value }))
                          }
                          className={inputBaseClass}
                        >
                          {meta.units.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="field-resigndt"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Resign Date
                        </label>
                        <DateMaskInput
                          id="field-resigndt"
                          disabled={isFormLocked}
                          value={form.resigndt}
                          onChange={(iso) =>
                            setForm((prev) => ({ ...prev, resigndt: iso }))
                          }
                          className={inputBaseClass}
                        />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="field-notes" className="block text-xs font-medium text-slate-700 mb-1">
                        Remarks / Notes
                      </label>
                      <textarea
                        id="field-notes"
                        rows={3}
                        disabled={isFormLocked}
                        value={form.notes}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, notes: e.target.value }))
                        }
                        className={`${inputBaseClass} resize-none`}
                      />
                    </div>

                    <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                      <div className="text-xs text-slate-500">
                        Manage PF remittance bank details separately for EPF Form No. 19.
                      </div>
                      <button
                        type="button"
                        disabled={!hasSelected || mode === 'add'}
                        onClick={handleOpenPfModal}
                        className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer"
                      >
                        <Landmark className="w-4 h-4 text-indigo-600" />
                        EPF Form No. 19 Bank Address
                      </button>
                    </div>
                  </div>
                )}

                {/* TAB 4: DOCUMENTS / ATTACHMENTS */}
                {activeTab === 'attachments' && (
                  <div className="space-y-5">
                    {/* Upload / Stage Document Card */}
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Paperclip className="w-4 h-4 text-indigo-600" />
                          <h3 className="text-sm font-semibold text-slate-800">
                            Upload Scanned Document
                          </h3>
                        </div>
                        <span className="text-[11px] text-slate-500">
                          {mode === 'add'
                            ? 'Staged locally until you click Save Employee'
                            : 'PDF, JPG, PNG, WebP'}
                        </span>
                      </div>

                      {/* Quick Preset Tags */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-medium text-slate-500 mr-1">
                          Document Type:
                        </span>
                        {DOC_TYPE_PRESETS.map((preset) => {
                          const active = attachmentDraft.doc_type === preset;
                          return (
                            <button
                              key={preset}
                              type="button"
                              disabled={mode === 'view' && !hasSelected}
                              onClick={() => handleSelectAttachmentPreset(preset)}
                              className={`rounded-full px-2.5 py-1 text-xs font-medium border transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                                active
                                  ? 'bg-indigo-600 text-white border-indigo-600'
                                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                              }`}
                            >
                              {preset}
                            </button>
                          );
                        })}
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                        <div className="md:col-span-3">
                          <label
                            htmlFor="att-doc-date"
                            className="block text-xs font-medium text-slate-700 mb-1"
                          >
                            Document Date <span className="text-rose-500">*</span>
                          </label>
                          <DateMaskInput
                            id="att-doc-date"
                            disabled={mode === 'view' && !hasSelected}
                            value={attachmentDraft.doc_date}
                            onChange={(iso) =>
                              setAttachmentDraft((prev) => ({
                                ...prev,
                                doc_date: iso || todayIso(),
                              }))
                            }
                            className={inputBaseClass}
                          />
                        </div>

                        <div className="md:col-span-4">
                          <label
                            htmlFor="att-description"
                            className="block text-xs font-medium text-slate-700 mb-1"
                          >
                            Description <span className="text-rose-500">*</span>
                          </label>
                          <input
                            id="att-description"
                            type="text"
                            disabled={mode === 'view' && !hasSelected}
                            value={attachmentDraft.description}
                            onChange={(e) =>
                              setAttachmentDraft((prev) => ({
                                ...prev,
                                description: e.target.value,
                              }))
                            }
                            placeholder="e.g. ESIC Card Scan / Aadhaar Copy"
                            className={inputBaseClass}
                          />
                        </div>

                        <div className="md:col-span-3">
                          <label
                            htmlFor="att-file"
                            className="block text-xs font-medium text-slate-700 mb-1"
                          >
                            File (PDF / Image) <span className="text-rose-500">*</span>
                          </label>
                          <input
                            ref={attachmentFileRef}
                            id="att-file"
                            type="file"
                            accept="application/pdf,image/jpeg,image/png,image/webp"
                            disabled={mode === 'view' && !hasSelected}
                            onChange={(e) => handleAttachmentFileChange(e.target.files?.[0] || null)}
                            className="block w-full text-xs text-slate-600 file:mr-2.5 file:rounded-lg file:border file:border-slate-300 file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-slate-700 hover:file:bg-slate-50 cursor-pointer disabled:opacity-50"
                          />
                        </div>

                        <div className="md:col-span-2">
                          <button
                            type="button"
                            disabled={uploadingAttachment || (mode === 'view' && !hasSelected)}
                            onClick={handleUploadAttachmentClick}
                            className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400 transition cursor-pointer disabled:cursor-not-allowed"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            {uploadingAttachment
                              ? 'Uploading...'
                              : mode === 'add'
                                ? 'Stage File'
                                : 'Upload'}
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Attachments Table */}
                    {(() => {
                      const rows = mode === 'add' ? stagedAttachments : attachments;
                      if (loadingAttachments) {
                        return (
                          <div className="p-8 text-center text-xs text-slate-500 border border-slate-200 rounded-xl">
                            Loading attachments...
                          </div>
                        );
                      }
                      if (rows.length === 0) {
                        return (
                          <div className="p-8 text-center text-xs text-slate-500 border border-dashed border-slate-300 rounded-xl bg-slate-50/40">
                            No scanned documents attached yet. Use the form above to upload PDFs or images.
                          </div>
                        );
                      }
                      return (
                        <div className="rounded-xl border border-slate-200 overflow-hidden">
                          <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse text-xs">
                              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                                <tr>
                                  <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Date</th>
                                  <th className="px-4 py-2.5 font-semibold">Description</th>
                                  <th className="px-4 py-2.5 font-semibold">File</th>
                                  <th className="px-4 py-2.5 font-semibold text-right whitespace-nowrap">
                                    Actions
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 bg-white">
                                {rows.map((item) => {
                                  const rowKey = item.localId || item.id;
                                  const resolvedLdgno = resolveAttachmentLdgno(item, form.ldgno);
                                  const viewUrl = item.localId
                                    ? item.previewUrl
                                    : getEmployeeAttachmentUrl(resolvedLdgno, item.id, false);
                                  const isConfirming = confirmDeleteAttachmentId === rowKey;
                                  return (
                                    <tr key={rowKey} className="hover:bg-slate-50/80 transition-colors">
                                      <td className="px-4 py-2.5 whitespace-nowrap font-mono text-slate-700">
                                        {isoToDisplayDate(item.doc_date) || item.doc_date}
                                      </td>
                                      <td className="px-4 py-2.5">
                                        <div className="flex items-center gap-2 flex-wrap">
                                          <button
                                            type="button"
                                            onClick={() => handleOpenAttachmentPreview(item)}
                                            className="font-semibold text-slate-900 hover:text-indigo-700 text-left cursor-pointer"
                                          >
                                            {item.description}
                                          </button>
                                          {item.doc_type ? (
                                            <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                                              {item.doc_type}
                                            </span>
                                          ) : null}
                                          {item.localId ? (
                                            <span className="rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-medium text-amber-800">
                                              Staged
                                            </span>
                                          ) : null}
                                        </div>
                                      </td>
                                      <td className="px-4 py-2.5 text-slate-600">
                                        <div className="flex items-center gap-1.5">
                                          <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                          <span className="truncate max-w-[200px]" title={item.file_name}>
                                            {item.file_name}
                                          </span>
                                          <span className="text-slate-400 whitespace-nowrap">
                                            ({formatFileSize(item.file_size)})
                                          </span>
                                        </div>
                                      </td>
                                      <td className="px-4 py-2.5 whitespace-nowrap text-right">
                                        {isConfirming ? (
                                          <div className="inline-flex items-center gap-1.5">
                                            <button
                                              type="button"
                                              onClick={() => setConfirmDeleteAttachmentId(null)}
                                              className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                                            >
                                              Cancel
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => handleDeleteAttachmentItem(item)}
                                              className="rounded bg-rose-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-rose-700 cursor-pointer"
                                            >
                                              Confirm
                                            </button>
                                          </div>
                                        ) : (
                                          <div className="inline-flex items-center gap-1.5">
                                            <button
                                              type="button"
                                              disabled={!viewUrl}
                                              onClick={() => handleOpenAttachmentPreview(item)}
                                              className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                                            >
                                              <Eye className="w-3 h-3" />
                                              Preview
                                            </button>
                                            {viewUrl ? (
                                              <a
                                                href={viewUrl}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-indigo-700 hover:bg-indigo-50"
                                              >
                                                <ExternalLink className="w-3 h-3" />
                                                Open
                                              </a>
                                            ) : (
                                              <button
                                                type="button"
                                                disabled
                                                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-400 cursor-not-allowed"
                                              >
                                                <ExternalLink className="w-3 h-3" />
                                                Open
                                              </button>
                                            )}
                                            <button
                                              type="button"
                                              onClick={() => setConfirmDeleteAttachmentId(rowKey)}
                                              className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-100 cursor-pointer"
                                            >
                                              <Trash2 className="w-3 h-3" />
                                              Delete
                                            </button>
                                          </div>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* TAB 5: 28-COLUMN SALARY HISTORY */}
                {activeTab === 'history' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-800">
                          Monthly Salary Transactions (28 Columns)
                        </h3>
                        <span className="text-xs text-slate-500">
                          Ordered chronologically by month
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={salaryHistory.length === 0 || !canViewSalary}
                          onClick={() =>
                            setSlipFilter({
                              ldgno: form.ldgno,
                              month_year: salaryHistory[salaryHistory.length - 1]?.emth || '',
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          Print Salary Slip
                        </button>
                        {canModify && (
                          <button
                            type="button"
                            disabled={parsingSalaryPdf}
                            onClick={() => salaryPdfInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 transition cursor-pointer disabled:opacity-50"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            {parsingSalaryPdf ? 'Parsing Salary PDF…' : 'Upload Salary PDF'}
                          </button>
                        )}
                      </div>
                    </div>
                    {!canViewSalary ? (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800 flex items-center gap-2">
                        <Lock className="w-4 h-4 shrink-0" />
                        <span>Salary history figures are hidden for your account.</span>
                      </div>
                    ) : (
                      <PayrollHistoryGrid
                        rows={salaryHistory}
                        loading={loadingDetail}
                        onPrintSlip={(row) =>
                          setSlipFilter({
                            ldgno: row.eldg,
                            month_year: row.emth,
                          })
                        }
                      />
                    )}
                  </div>
                )}
              </div>
            )}
          </form>
        </main>
      </div>
          )}
        </div>
      </div>

      {/* Compact Bottom-Left More Menu Fallback When Sidebar Collapsed */}
      {!sidebarOpen && (
        <footer className="shrink-0 bg-white border-t border-slate-200 px-3 py-2 flex items-center justify-start text-xs text-slate-600 print:hidden">
          <div ref={moreMenuRef} data-more-menu="true" className="relative inline-block">
            {moreMenuOpen && (
              <div
                role="menu"
                aria-label="Session and admin actions"
                className="absolute bottom-full left-0 mb-2 z-50 w-52 rounded-xl border border-slate-200 bg-white p-2 shadow-xl space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-800 min-w-0">
                    <User className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{currentUser.username}</span>
                  </span>
                  <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white uppercase shrink-0">
                    {isAdmin ? 'Admin' : 'User'}
                  </span>
                </div>
                <div className="border-t border-slate-100 pt-1 space-y-1">
                  {isAdmin && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setUserMgmtOpen(true);
                      }}
                      className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 transition cursor-pointer text-left"
                    >
                      <UserCog className="w-3.5 h-3.5 shrink-0" />
                      User Rights
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      setChangeCredsOpen(true);
                    }}
                    className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition cursor-pointer text-left"
                  >
                    <KeyRound className="w-3.5 h-3.5 shrink-0" />
                    Credentials
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      handleLogout();
                    }}
                    className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 transition cursor-pointer text-left"
                  >
                    <LogOut className="w-3.5 h-3.5 shrink-0" />
                    Logout
                  </button>
                </div>
              </div>
            )}
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={moreMenuOpen}
              onClick={() => setMoreMenuOpen((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition cursor-pointer touch-manipulation ${
                moreMenuOpen
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-700 shadow-sm'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Menu className="w-3.5 h-3.5" />
              <span>More</span>
            </button>
          </div>
        </footer>
      )}

      {/* EPF Form No. 19 Modal */}
      <EpfForm19Modal
        open={pfModal.open}
        employeeLabel={form.empname ? `${form.uniqid} — ${form.empname}` : ''}
        initialData={pfModal.data}
        saving={pfModal.saving}
        onSave={handleSavePfBank}
        onClose={() => setPfModal((prev) => ({ ...prev, open: false }))}
      />

      {/* In-Tab Document / Image / PDF Preview Modal */}
      <AttachmentPreviewModal
        attachment={previewAttachment}
        onClose={() => setPreviewAttachment(null)}
      />

      {/* Salary Register PDF Import Review Modal */}
      <SalaryPdfImportModal
        open={Boolean(salaryPdfPreview)}
        parsedData={salaryPdfPreview}
        employees={employees}
        activeCompany={activeCompany}
        importing={importingSalaryPdf}
        onEmployeeCreated={async (createdEmp) => {
          await refreshList(searchQuery);
          if (createdEmp?.ldgno && form.ldgno === createdEmp.ldgno) {
            await loadEmployee(createdEmp.ldgno, mode);
          }
        }}
        onEmployeeMapped={async (mappedEmp) => {
          await refreshList(searchQuery);
          if (mappedEmp?.ldgno && form.ldgno === mappedEmp.ldgno) {
            await loadEmployee(mappedEmp.ldgno, mode);
          }
        }}
        onConfirm={handleConfirmSalaryPdfImport}
        onClose={() => {
          setSalaryPdfPreview(null);
          setReplaceExistingPdf(false);
        }}
      />

      {/* Confirm Replace Existing Salary Data Modal */}
      {pendingPdfReplace && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Replace Existing Salary Data"
        >
          <div className="w-full max-w-md rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-amber-50 border-b border-amber-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-amber-900">
                Existing Salary Data Found ({pendingPdfReplace.parsed.month_label})
              </h3>
            </div>
            <div className="p-5 text-xs text-slate-700 space-y-2.5">
              <p>
                Found <strong>{pendingPdfReplace.existingCount}</strong> existing salary record(s) in{' '}
                <code>empsalarytrn</code> for{' '}
                <strong>{pendingPdfReplace.parsed.month_label}</strong>.
              </p>
              <p>
                Do you want to remove the old salary data for this month and replace it with the newly uploaded PDF{' '}
                (<strong>{pendingPdfReplace.parsed.file_name}</strong>)?
              </p>
              <p className="text-[11px] text-slate-500">
                Old records are only deleted if you confirm here and then accept &amp; import in the preview grid.
              </p>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setPendingPdfReplace(null);
                  setReplaceExistingPdf(false);
                }}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const { parsed } = pendingPdfReplace;
                  setPendingPdfReplace(null);
                  setReplaceExistingPdf(true);
                  setSalaryPdfPreview(parsed);
                }}
                className="rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
              >
                Confirm Replace
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Company Profile Manager Modal */}
      <CompanyProfileModal
        open={companyModalOpen}
        companies={companies}
        activeCompany={activeCompany}
        onChanged={refreshCompanies}
        onClose={() => setCompanyModalOpen(false)}
      />

      {/* Form V Salary / Wage - Slip Print Preview */}
      <SalarySlipPrintView
        open={Boolean(slipFilter)}
        initialMonth={slipFilter?.month_year || ''}
        ldgno={slipFilter?.ldgno ?? null}
        uniqid={slipFilter?.uniqid || ''}
        activeCompany={activeCompany}
        companies={companies}
        onClose={() => setSlipFilter(null)}
      />

      {/* Statutory Reports (PF / ESIC / P.T.) Modal */}
      <StatutoryReportModal
        open={statutoryModalOpen}
        activeCompany={activeCompany}
        companies={companies}
        onClose={() => setStatutoryModalOpen(false)}
      />

      {/* Two-Step Raw Salary Sheet Importer & Editable Preview Grid */}
      <SalarySheetImportModal
        open={sheetImportOpen}
        activeCompany={activeCompany}
        employees={employees}
        initialPreview={sheetInitialPreview}
        onEmployeeCreated={async () => {
          await refreshList(searchQuery);
        }}
        onEmployeeMapped={async () => {
          await refreshList(searchQuery);
        }}
        onCommitted={async (res) => {
          setSalaryRefreshKey((k) => k + 1);
          if (form.ldgno) {
            await loadEmployee(form.ldgno, mode);
          }
          showSuccess(
            `Saved ${res.month_year}: ${res.inserted_count} inserted, ${res.updated_count} updated, ${res.skipped_count} skipped.`
          );
        }}
        onOpenWageRegister={(meta, previewRows) =>
          setWageRegisterState({ previewOverride: { meta, rows: previewRows } })
        }
        onClose={() => {
          setSheetImportOpen(false);
          setSheetInitialPreview(null);
        }}
      />

      {/* Form-1 / Form-13 Wage Register Print View */}
      <WageRegisterPrintView
        open={Boolean(wageRegisterState)}
        activeCompany={activeCompany}
        companies={companies}
        previewOverride={wageRegisterState?.previewOverride || null}
        onClose={() => setWageRegisterState(null)}
      />

      {/* Change Credentials Modal */}
      <ChangeCredentialsModal
        open={changeCredsOpen}
        currentUser={currentUser}
        onSuccess={(updatedUser) => {
          setCurrentUser(updatedUser);
          showSuccess('Credentials updated successfully.');
        }}
        onClose={() => setChangeCredsOpen(false)}
      />

      {/* Admin User Management & Rights Modal */}
      <UserManagementModal
        open={userMgmtOpen}
        currentUser={currentUser}
        onClose={() => setUserMgmtOpen(false)}
      />

      {/* Reorderable Contract Items Modal */}
      <ContractItemsModal
        open={contractModalOpen}
        employeeName={form.empname}
        uniqid={form.uniqid}
        itemsCatalog={itemsCatalog}
        initialSelectedIds={form.allowed_job_rate_ids || []}
        initialSelectedRates={form.allowed_job_rates || []}
        canModify={!isFormLocked && canModify}
        canViewRates={canViewRates}
        isAddMode={mode === 'add'}
        onRefreshRates={() => fetchItems().then(setItemsCatalog).catch(() => {})}
        onSaved={(nextIds, nextContractEnabled, nextRates) => {
          setForm((prev) => {
            const updated = {
              ...prev,
              allowed_job_rate_ids: nextIds,
              allowed_job_rates: Array.isArray(nextRates) ? nextRates : prev.allowed_job_rates,
              contract_enabled: nextContractEnabled,
            };
            if (mode === 'view') {
              setInitialSnapshot(JSON.stringify(updated));
            }
            return updated;
          });
          if (mode !== 'add') {
            showSuccess(
              `Saved ${nextIds.length} contract item(s) for ${form.empname || form.uniqid}.`
            );
          }
        }}
        onClose={() => setContractModalOpen(false)}
      />
    </div>
  );
}
