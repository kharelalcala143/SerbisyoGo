const SUPABASE_URL = 'https://gvscesulzerskdgqnpem.supabase.co';

const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_YaDcoN7WroEvHQJ0h3sSVw__6HyFW7K';
const KEY = 'serbisyoGoDemoData';

const ROLE_LABELS = {
  resident: 'RESIDENT',
  staff_secretary: 'STAFF / SECRETARY',
  official_captain: 'OFFICIAL / CAPTAIN',
};

const initial = {
  users: [
    { username: 'demo_resident', password: '1234', name: 'Juan Dela Cruz', role: 'resident' },
    { username: 'demo_staff', password: '1234', name: 'Maria Santos', role: 'staff_secretary' },
    { username: 'demo_official', password: '1234', name: 'Barangay Official / Captain', role: 'official_captain' },
    { username: 'demo_captain', password: '1234', name: 'Barangay Official / Captain', role: 'official_captain' },
  ],
  applications: [
    {
      id: 'DEMO-APP-001',
      user_id: 'demo-applicant-001',
      full_name: 'Sample Staff Applicant',
      username: 'sample_staff',
      requested_role: 'staff',
      barangay_id: 'Ampayon',
      applicant_note: 'Application for barangay staff access.',
      status: 'pending',
      created_at: '2026-12-01T08:00:00.000Z'
    },
    {
      id: 'DEMO-APP-002',
      user_id: 'demo-applicant-002',
      full_name: 'Sample Official Applicant',
      username: 'sample_official',
      requested_role: 'official',
      barangay_id: 'Ampayon',
      applicant_note: 'Application for barangay official access.',
      status: 'pending',
      created_at: '2026-12-01T09:00:00.000Z'
    }
  ],
  requests: [
    {
      id: 'SG-2026-001',
      resident: 'Juan Dela Cruz',
      username: 'resident',
      type: 'Barangay Clearance',
      date: '2026-11-25',
      description: 'Request for barangay clearance for employment purposes.',
      status: 'Pending',
      updated: '2026-11-25',
      created: '2026-11-25',
    },
    {
      id: 'SG-2026-002',
      resident: 'Liza Mendoza',
      username: 'liza',
      type: 'Certificate of Residency',
      date: '2026-11-24',
      description: 'Certificate needed for school enrollment.',
      status: 'Processing',
      updated: '2026-11-27',
      created: '2026-11-24',
    },
    {
      id: 'SG-2026-003',
      resident: 'Juan Dela Cruz',
      username: 'resident',
      type: 'Indigency Certificate',
      date: '2026-11-18',
      description: 'For medical assistance application.',
      status: 'Completed',
      updated: '2026-11-21',
      created: '2026-11-18',
    },
    {
      id: 'SG-2026-004',
      resident: 'Pedro Garcia',
      username: 'pedro',
      type: 'Other',
      date: '2026-11-28',
      description: 'Report regarding a damaged streetlight.',
      status: 'Pending',
      updated: '2026-11-28',
      created: '2026-11-28',
    },
  ],
};

// ---------- App state ----------

let data = loadData();
let current = null; // logged-in user
let page = 'dashboard';
let selectedId = null; // request open in the modal
let authMode = 'login';


// ---------- Supabase connection ----------
const AUTH_FUNCTION_URL = `${SUPABASE_URL}/functions/v1/username-auth`;
const SESSION_KEY = 'serbisyoGoSupabaseSession';
let accessToken = null;
let isDemoSession = false;

async function callUsernameAuth(payload) {
  const response = await fetch(AUTH_FUNCTION_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': SUPABASE_PUBLISHABLE_KEY,
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {})
    },
    body: JSON.stringify(payload)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'Authentication request failed.');
  return result;
}

function saveSupabaseSession(session) {
  accessToken = session.access_token;

  localStorage.setItem(SESSION_KEY, JSON.stringify({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_at: session.expires_at,
    expires_in: session.expires_in,
    token_type: session.token_type
  }));
}


async function supabaseRequest(tablePath, options = {}) {
  if (!accessToken) {
    throw new Error('Your session has expired. Please log in again.');
  }

  const response = await fetch(
    `${SUPABASE_URL}/rest/v1/${tablePath}`,
    {
      ...options,
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
        ...(options.headers || {})
      }
    }
  );

  const raw = await response.text();

  let result = null;

  try {
    result = raw ? JSON.parse(raw) : null;
  } catch {
    result = raw;
  }

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error(
        'Your session is invalid or expired. Please log in again.'
      );
    }

    if (response.status === 403) {
      throw new Error(
        'You do not have permission to perform this action.'
      );
    }

    throw new Error(
      result?.message ||
      result?.details ||
      result?.hint ||
      `Database request failed (${response.status}).`
    );
  }

  return result;
}


function frontendRole(role) {
  if (role === 'staff') return 'staff_secretary';
  if (role === 'official') return 'official_captain';
  return role;
}

const DB_STATUS_LABELS = {
  submitted: 'Pending',
  pending: 'Pending',
  under_review: 'Under review',
  processing: 'Processing',
  ready_for_pickup: 'Ready for pickup',
  completed: 'Completed',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

const FRONTEND_STATUS_VALUES = {
  Pending: 'submitted',
  'Under review': 'under_review',
  Processing: 'processing',
  'Ready for pickup': 'ready_for_pickup',
  Completed: 'completed',
  Rejected: 'rejected',
  Cancelled: 'cancelled',
};

function displayStatus(status) {
  return DB_STATUS_LABELS[status] || status || 'Pending';
}




async function loadSupabaseRequests() {
  try {
    console.log("========== REQUEST LOADING START ==========");

    // STEP 1: Retrieve all requests permitted by Supabase RLS
    const rows = await supabaseRequest(
      'service_requests?select=id,resident_id,barangay_id,service_name,subject,description,status,created_at,updated_at&order=created_at.desc'
    );

    const requests = rows || [];

    console.log("TOTAL SUPABASE REQUESTS:", requests.length);

    // STEP 2: Collect resident IDs
    const residentIds = [
      ...new Set(
        requests
          .map(row => row.resident_id)
          .filter(Boolean)
      )
    ];

    // STEP 3: Retrieve resident profiles
    const profileMap = new Map();

    if (residentIds.length > 0) {
      const idList = residentIds.join(',');

      const profiles = await supabaseRequest(
        `profiles?select=id,full_name,username&id=in.(${idList})`
      );

      (profiles || []).forEach(profile => {
        profileMap.set(profile.id, profile);
      });
    }

    // STEP 4: Map requests
    data.requests = requests.map(row => {
      const profile = profileMap.get(row.resident_id);

      return {
        id: row.id,
        uuid: row.id,
        residentId: row.resident_id,

        resident: profile?.full_name || 'Resident',
        username: profile?.username || '',

        barangayId: row.barangay_id || '',

        type: row.service_name || row.subject || 'Unspecified service',

        date: (row.created_at || '').slice(0, 10),

        description: row.description || '',
        subject: row.subject || '',

        dbStatus: row.status || 'submitted',

        // Convert database status into dashboard labels
        status: displayStatus(row.status),

        updated: (
          row.updated_at || row.created_at || ''
        ).slice(0, 10),

        created: (row.created_at || '').slice(0, 10)
      };
    });

    // STEP 5: Sort newest requests first
    data.requests.sort((a, b) =>
      new Date(b.created).getTime() -
      new Date(a.created).getTime()
    );

    console.log("FINAL REQUESTS:", data.requests);
    console.log("TOTAL REQUESTS:", data.requests.length);

    console.log("========== REQUEST LOADING END ==========");

  } catch (error) {
    console.error("ERROR LOADING REQUESTS:", error);
    throw error;
  }
}





async function restoreSupabaseSession() {
  try {
    const saved = JSON.parse(
      localStorage.getItem(SESSION_KEY) || 'null'
    );

    if (!saved?.access_token || !saved?.refresh_token) return;

    let session = saved;

    // Check whether the access token is still valid.
    let response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${session.access_token}`
      }
    });

    // Refresh expired access token.
    if (!response.ok) {
      const refreshResponse = await fetch(
        `${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`,
        {
          method: 'POST',
          headers: {
            apikey: SUPABASE_PUBLISHABLE_KEY,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            refresh_token: session.refresh_token
          })
        }
      );

      if (!refreshResponse.ok) {
        accessToken = null;
        current = null;
        localStorage.removeItem(SESSION_KEY);
        return;
      }

      session = await refreshResponse.json();
      saveSupabaseSession(session);

      response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
        headers: {
          apikey: SUPABASE_PUBLISHABLE_KEY,
          Authorization: `Bearer ${session.access_token}`
        }
      });
    }

    if (!response.ok) {
      throw new Error('Unable to restore your account session.');
    }

    const authUser = await response.json();

    accessToken = session.access_token;

    const profiles = await supabaseRequest(
      `profiles?id=eq.${encodeURIComponent(authUser.id)}&select=id,full_name,username,role`
    );

    if (!profiles?.length) {
      throw new Error('Your account profile was not found.');
    }

    current = {
      id: authUser.id,
      name: profiles[0].full_name,
      username: profiles[0].username,
      role: profiles[0].role
    };

    isDemoSession = false;

    await loadSupabaseRequests();
    showApplication();

  } catch (error) {
    console.warn('Could not restore Supabase session:', error);
  }
}


function showApplication() {
  $('auth').classList.add('hidden');
  $('app').classList.remove('hidden');
  $('userName').textContent = current.name;
  $('avatar').textContent = current.name.charAt(0).toUpperCase();
  $('roleTag').textContent = ROLE_LABELS[current.role] || current.role.toUpperCase();
  page = 'dashboard';
  renderNav();
  render();
}


// ---------- Helpers ----------

function $(id) {
  return document.getElementById(id);
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function esc(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value ?? '').replace(/[&<>"']/g, (char) => entities[char]);
}

function toast(message) {
  const root = $('toastRoot');
  root.innerHTML = `<div class="toast">${esc(message)}</div>`;
  setTimeout(() => (root.innerHTML = ''), 3000);
}

// ---------- Storage ----------

function loadData() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (!saved) return structuredClone(initial);

    // Keep newly added demo data compatible with previously saved browser data.
    if (!Array.isArray(saved.applications)) {
      saved.applications = structuredClone(initial.applications);
    }

    // Convert old role names to the current ones
    saved.users = (saved.users || []).map((user) => {
      if (user.role === 'staff' || user.role === 'secretary') user.role = 'staff_secretary';
      if (user.role === 'official' || user.role === 'captain') user.role = 'official_captain';
      return user;
    });

    // Make sure both official accounts exist
    ['official', 'captain'].forEach((username) => {
      if (!saved.users.some((user) => user.username === username)) {
        saved.users.push({
          username,
          password: '1234',
          name: 'Barangay Official / Captain',
          role: 'official_captain',
        });
      }
    });

    return saved;
  } catch (error) {
    return structuredClone(initial);
  }
}

function save() {
  localStorage.setItem(KEY, JSON.stringify(data));
}

// ---------- Authentication ----------

function setAuthMode(mode) {
  authMode = mode;
  const isLogin = mode === 'login';

  $('loginForm').classList.toggle('hidden', !isLogin);
  $('registerForm').classList.toggle('hidden', isLogin);
  $('loginTab').classList.toggle('active', isLogin);
  $('registerTab').classList.toggle('active', !isLogin);

  $('authTitle').textContent = isLogin ? 'Welcome back' : 'Create your account';
  $('authSub').textContent = isLogin
    ? 'Sign in to continue to your account.'
    : 'Choose the account type that matches your barangay role.';
  if (!isLogin) registrationRoleChanged();
}



async function login(event) {
  event.preventDefault();

  const username = $('loginUser').value.trim().toLowerCase();
  const password = $('loginPass').value;
  const selectedRole = $('loginRole').value;

  // =====================================
  // 1. CHECK DEMO ACCOUNTS FIRST
  // =====================================
  const demoUser = data.users.find(
    (user) =>
      user.username.toLowerCase() === username &&
      user.password === password
  );

  if (demoUser) {
    if (demoUser.role !== selectedRole) {
      return toast(
        'The selected role does not match the demo account.'
      );
    }

    console.log('LOGIN MODE: DEMO ACCOUNT');

    isDemoSession = true;
    accessToken = null;

    enter(demoUser);

    toast('Logged in successfully using Demo Mode.');
    return;
  }

  // =====================================
  // 2. CHECK REAL SUPABASE ACCOUNTS
  // =====================================
  try {
    const result = await callUsernameAuth({
      action: 'login',
      username,
      password
    });

    if (result.pendingApproval) {
      throw new Error(
        'Your barangay personnel account is still awaiting approval.'
      );
    }

    if (!result.session?.access_token || !result.user) {
      throw new Error(
        'The login service did not return a valid session.'
      );
    }

    // Convert database roles into frontend roles
    const roleMap = {
      resident: 'resident',
      staff: 'staff_secretary',
      official: 'official_captain',
      staff_secretary: 'staff_secretary',
      official_captain: 'official_captain'
    };

    const accountRole = roleMap[result.profile?.role];

    if (!accountRole || accountRole !== selectedRole) {
      throw new Error(
        'The selected role does not match your approved account role.'
      );
    }

    // Save Supabase session
    saveSupabaseSession(result.session);

    console.log('LOGIN MODE: SUPABASE');
    console.log('ACCESS TOKEN EXISTS:', Boolean(accessToken));
    console.log(
      'SESSION SAVED:',
      Boolean(localStorage.getItem(SESSION_KEY))
    );

    current = {
      id: result.user.id,
      name: result.profile.full_name,
      username: result.profile.username,
      role: accountRole
    };
    isDemoSession = false;

    // Load service requests
    await loadSupabaseRequests();

    // Open application
    showApplication();

    toast('Logged in successfully.');

  } catch (error) {
    console.error('Login error:', error);

    toast(error.message || 'Unable to log in.');
  }
}


function registrationRoleChanged() {
  const role = $('regRole')?.value;
  const note = $('regRoleNote');
  const barangayField = $('regBarangayField');
  const barangayInput = $('regBarangay');
  if (barangayField) barangayField.classList.toggle('hidden', role === 'resident');
  if (barangayInput) barangayInput.required = role !== 'resident';
  if (!note) return;

  note.textContent =
    role === 'resident'
      ? 'Resident accounts can be used after registration.'
      : 'Barangay personnel registrations require verification and approval before access is granted.';
}


async function register(event) {
  event.preventDefault();

  const name = $('regName').value.trim();
  const username = $('regUser').value.trim().toLowerCase();
  const password = $('regPass').value;
  const requestedRole = $('regRole').value;

  // Automatically assign Barangay Ampayon
  const barangayId = 'Ampayon';

  // Validate registration
  if (!name) {
    return toast('Please enter your full name.');
  }

  if (!username) {
    return toast('Please enter a username.');
  }

  if (password !== $('regConfirm').value) {
    return toast('Passwords do not match.');
  }

  if (password.length < 8) {
    return toast('Password must be at least 8 characters.');
  }

  // Barangay personnel must provide their Barangay ID / Name
  if (requestedRole !== 'resident' && !barangayId) {
    return toast('Please enter your Barangay ID or name.');
  }

  try {
    const result = await callUsernameAuth({
      action: 'register',
      fullName: name,
      username,
      password,
      requestedRole,

      // IMPORTANT: Use barangayId, NOT barangay_id
      barangayId: barangayId
    });

    // Personnel registration requires approval
    if (result.pendingApproval) {
      $('registerForm').reset();
      registrationRoleChanged();
      setAuthMode('login');

      return toast(
        result.message ||
        'Registration submitted for barangay verification.'
      );
    }

    // Resident registration
    if (!result.session?.access_token || !result.user) {
      throw new Error(
        result.error ||
        'Account created. Please log in using your username and password.'
      );
    }

    saveSupabaseSession(result.session);

    current = {
      id: result.user.id,
      name,
      username,
      role: 'resident',
      barangay_id: result.profile?.barangay_id || null
    };

    isDemoSession = false;

    await loadSupabaseRequests();
    showApplication();

    toast('Resident account created successfully.');

  } catch (error) {
    console.error('REGISTRATION ERROR:', error);
    toast(error.message || 'Registration failed.');
  }
}

function toggleDemo() {
  const box = $('demoOptions');
  const opening = box.classList.contains('hidden');
  box.classList.toggle('hidden');
  $('demoToggle').textContent = opening ? 'Hide demo options' : 'Show demo options';
}

function demoLogin() {
  const role = $('demoRole').value;
  const demoUser = data.users.find((user) => user.role === role);
  if (!demoUser) return toast('Demo account is unavailable.');
  isDemoSession = true;
  accessToken = null;
  enter(demoUser);
}

function enter(user) {
  current = user;
  showApplication();
}

function logout() {
  current = null;
  accessToken = null;
  isDemoSession = false;
  localStorage.removeItem(SESSION_KEY);
  $('app').classList.add('hidden');
  $('auth').classList.remove('hidden');
  $('loginPass').value = '';
}

// ---------- Navigation ----------

function isAdmin() {
  return ['staff_secretary', 'official_captain'].includes(current.role);
}

// Each item is [page id, icon, label]
const NAV_ITEMS = {
  resident: [
    ['dashboard', '▦', 'Dashboard'],
    ['new', '+', 'Submit a Request'],
    ['myrequests', '▤', 'My Requests'],
  ],
  official_captain: [
    ['dashboard', '▦', 'Dashboard'],
    ['requests', '▤', 'All Requests'],
    ['reports', '▥', 'Request Summary'],
    ['applications', '✓', 'Account Applications'],
  ],
  staff_secretary: [
    ['dashboard', '▦', 'Dashboard'],
    ['new', '+', 'Record Request'],
    ['requests', '▤', 'Manage Requests'],
    ['history', '◷', 'Request History'],
  ],
};

function renderNav() {
  const items = NAV_ITEMS[current.role] || NAV_ITEMS.staff_secretary;

  $('nav').innerHTML = items
    .map(
      ([id, icon, label]) => `
        <button class="${page === id ? 'active' : ''}" onclick="go('${id}')">
          <span class="nav-ico">${icon}</span>${label}
        </button>`,
    )
    .join('');
}


async function go(nextPage) {
  page = nextPage;
  renderNav();

  // Refresh records whenever the user opens a data page
  if (
    !isDemoSession &&
    accessToken &&
    ['dashboard', 'requests', 'myrequests', 'reports'].includes(page)
  ) {
    try {
      await loadSupabaseRequests();
    } catch (error) {
      console.error('Unable to refresh requests:', error);
      toast('Unable to refresh service requests.');
    }
  }

  if (page === 'applications' && current.role === 'official_captain') {
    try {
      await loadAccountApplications();
    } catch (error) {
      console.error('Unable to load account applications:', error);
      toast(error.message || 'Unable to load account applications.');
    }
  }

  await render();
}


async function render() {
  if (!current) return;

  const views = {
    dashboard,
    new: newRequest,
    requests: requestList,
    myrequests: requestList,
    history: requestHistoryPage,
    reports,
    applications: accountApplicationsPage,
  };
  $('main').innerHTML = await (views[page] || dashboard)();
}

// ---------- Account applications (Barangay Official / Captain) ----------

async function loadAccountApplications() {
  if (isDemoSession) return;

  const result = await callUsernameAuth({ action: 'listApplications' });
  data.applications = result.applications || [];
}

function applicationStatusTag(status) {
  const label = String(status || 'pending').toLowerCase();
  return `<span class="status ${label}">${esc(label.charAt(0).toUpperCase() + label.slice(1))}</span>`;
}

async function accountApplicationsPage() {
  if (current.role !== 'official_captain') {
    return `${pageHead('Account Applications', 'Only the Barangay Official / Captain can review account applications.')}
      <div class="panel"><div class="empty"><b>Access restricted</b><p>This page is available only to an authorized Barangay Official / Captain.</p></div></div>`;
  }

  const applications = [...(data.applications || [])]
    .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));

  const pendingCount = applications.filter(app => app.status === 'pending').length;
  const rows = applications.length ? applications.map(app => {
    const roleLabel = app.requested_role === 'staff' ? 'Barangay Staff / Secretary' : 'Barangay Official / Captain';
    const date = app.created_at ? new Date(app.created_at).toLocaleString() : '—';
    const actions = app.status === 'pending'
      ? `<div class="application-actions">
           <button class="btn btn-primary btn-small" onclick="reviewAccountApplication('${esc(app.id)}', 'approved')">Approve</button>
           <button class="btn btn-light btn-small" onclick="reviewAccountApplication('${esc(app.id)}', 'rejected')">Reject</button>
         </div>`
      : applicationStatusTag(app.status);

    return `<tr>
      <td><b>${esc(app.full_name || 'Applicant')}</b><br><small>@${esc(app.username || '')}</small></td>
      <td>${esc(roleLabel)}</td>
      <td>${esc(app.barangay_id || '—')}</td>
      <td>${esc(app.applicant_note || '—')}</td>
      <td>${esc(date)}</td>
      <td>${applicationStatusTag(app.status)}</td>
      <td>${actions}</td>
    </tr>`;
  }).join('') : '';

  return `
    ${pageHead('Account Applications', 'Review and approve registrations from barangay personnel.')}
    <section class="grid stats">
      ${statCard('Total applications', applications.length, '▤', 'All submitted applications')}
      ${statCard('Pending', pendingCount, '◷', 'Awaiting your review')}
      ${statCard('Approved', applications.filter(app => app.status === 'approved').length, '✓', 'Approved accounts')}
      ${statCard('Rejected', applications.filter(app => app.status === 'rejected').length, '×', 'Rejected applications')}
    </section>
    <div class="panel">
      <div class="panel-head">
        <h3>Submitted applications</h3>
        <button class="btn btn-light" onclick="go('applications')">Refresh</button>
      </div>
      ${applications.length ? `<div class="table-wrap"><table class="application-table">
        <thead><tr><th>Applicant</th><th>Requested account</th><th>Barangay ID / Name</th><th>Applicant note</th><th>Date applied</th><th>Status</th><th>Action</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>` : `<div class="empty"><b>No account applications found</b><p>New barangay personnel registrations will appear here.</p></div>`}
    </div>`;
}

async function reviewAccountApplication(applicationId, decision) {
  if (current?.role !== 'official_captain') {
    return toast('Only the Barangay Official / Captain can review applications.');
  }

  const verb = decision === 'approved' ? 'approve' : 'reject';
  if (!window.confirm(`Are you sure you want to ${verb} this account application?`)) return;

  try {
    if (isDemoSession) {
      const application = (data.applications || []).find(app => app.id === applicationId);
      if (!application || application.status !== 'pending') {
        return toast('This application is no longer pending.');
      }

      application.status = decision;
      application.reviewed_at = new Date().toISOString();
      application.reviewed_by = current.username;

      // Simulate the role/status change in demo mode only.
      const demoApplicant = data.users.find(user => user.username === application.username);
      if (demoApplicant && decision === 'approved') {
        demoApplicant.role = application.requested_role === 'staff' ? 'staff_secretary' : 'official_captain';
      }

      save();
      await render();
      return toast(`Demo application ${decision}.`);
    }

    const result = await callUsernameAuth({
      action: 'reviewApplication',
      applicationId,
      decision
    });

    await loadAccountApplications();
    await render();
    toast(result.message || `Application ${decision}.`);
  } catch (error) {
    console.error('Application review error:', error);
    toast(error.message || 'Unable to update this application.');
  }
}


// ---------- Request data ----------

function allRequests() {
  return [...data.requests].sort((a, b) => b.created.localeCompare(a.created));
}

function visibleRequests() {
  if (current.role !== 'resident') return allRequests();
  return allRequests().filter((request) => request.username === current.username);
}

function countStatus(list, status) {
  return list.filter((request) => request.status === status).length;
}

// ---------- Reusable components ----------

function statusTag(status) {
  const label = displayStatus(status);
  return `<span class="status ${label.toLowerCase().replace(/\\s+/g, '-')}">${esc(label)}</span>`;
}

function pageHead(title, description, action = '') {
  return `
    <div class="page-head">
      <div>
        <div class="eyebrow">SerbisyoGo workspace</div>
        <h1>${title}</h1>
        <p>${description}</p>
      </div>
      ${action}
    </div>`;
}

function statCard(label, number, icon, note) {
  return `
    <div class="stat">
      <div class="stat-top">
        <span>${label}</span>
        <span class="stat-icon">${icon}</span>
      </div>
      <strong>${number}</strong>
      <small>${note}</small>
    </div>`;
}

function quickAction(target, icon, label) {
  return `
    <button onclick="go('${target}')">
      <span class="quick-icon">${icon}</span>
      <span>${label}</span>
    </button>`;
}

function detailItem(label, value, extraClass = '') {
  return `
    <div class="detail-item ${extraClass}">
      <small>${label}</small>
      <strong>${value}</strong>
    </div>`;
}

function tableHTML(list) {
  if (!list.length) {
    return `
      <div class="empty">
        <div>▤</div>
        <b>No service requests found</b>
        <p>Submitted requests will appear here.</p>
      </div>`;
  }

  const showResident = current.role !== 'resident';
  const rows = list
    .map(
      (r) => `
        <tr>
          <td><b>${r.id}</b></td>
          ${showResident ? `<td>${esc(r.resident)}</td>` : ''}
          <td>${esc(r.type)}</td>
          <td>${r.date}</td>
          <td>${statusTag(r.status)}</td>
          <td>
            <button class="btn btn-light btn-small" onclick="showDetails('${r.id}')">View details</button>
          </td>
        </tr>`,
    )
    .join('');

  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Request ID</th>
            ${showResident ? '<th>Resident</th>' : ''}
            <th>Request type</th>
            <th>Date submitted</th>
            <th>Status</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

// ---------- Page: Dashboard ----------

function dashboard() {
  const list = visibleRequests();
  const admin = isAdmin();
  const stats = admin ? allRequests() : list;

  const title = admin ? 'Service Request Overview' : 'Welcome, ' + current.name.split(' ')[0];
  const description = admin
    ? 'Monitor submitted requests and their current statuses.'
    : 'Submit a service request and conveniently monitor its progress.';
  const headerButton =
    current.role === 'resident'
      ? `<button class="btn btn-primary" onclick="go('new')">+ Submit request</button>`
      : '';

  const summaryAction =
    current.role === 'official_captain'
      ? quickAction('reports', '▥', 'View service summary') +
        quickAction('applications', '✓', 'Review account applications')
      : '';
  const actions = admin
    ? quickAction('requests', '▤', 'Review and manage requests') +
      quickAction('history', '◷', 'View request history') +
      summaryAction
    : quickAction('new', '+', 'Submit a new service request') +
      quickAction('myrequests', '◷', 'Track your submitted requests');

  return `
    ${pageHead(title, description, headerButton)}

    <section class="grid stats">
      ${statCard('Total requests', stats.length, '▤', 'Recorded service requests')}
      ${statCard('Pending', countStatus(stats, 'Pending'), '◷', 'Awaiting action')}
      ${statCard('Processing', countStatus(stats, 'Processing'), '↻', 'Currently being handled')}
      ${statCard('Completed', countStatus(stats, 'Completed'), '✓', 'Successfully completed')}
    </section>

    <section class="grid content-grid">
      <div class="panel">
        <div class="panel-head">
          <h3>${admin ? 'Recent service requests' : 'Your recent requests'}</h3>
          <button class="btn btn-light" onclick="go('${admin ? 'requests' : 'myrequests'}')">View all</button>
        </div>
        ${tableHTML(stats.slice(0, 5))}
      </div>

      <div class="panel">
        <div class="panel-head">
          <h3>Quick actions</h3>
        </div>
        <div class="quick-actions">${actions}</div>
        <div class="notice notice-status">
          Request statuses: <b>Pending</b> → <b>Processing</b> → <b>Completed</b>.
        </div>
      </div>
    </section>

    <div class="footer">SerbisyoGo · Barangay Service Request System · Frontend prototype</div>`;
}

// ---------- Page: New request ----------

function newRequest() {
  const staffEntry = isAdmin() && current.role !== 'resident';
  const title = staffEntry ? 'Record a Resident Request' : 'Submit a Service Request';
  const description = staffEntry
    ? 'Record a service request received from a resident.'
    : 'Fill in the details below. Your request will be added to your request list.';
  const residentAttributes = staffEntry ? 'required placeholder="Enter resident full name"' : 'readonly';

  return `
    ${pageHead(title, description)}

    <div class="panel panel-form">
      <div class="notice">
        Please provide accurate information so barangay personnel can review and process the request.
      </div>

      <form onsubmit="submitRequest(event)">
        <div class="form-grid">
          <div class="field">
            <label>Resident name</label>
            <input id="reqResident" value="${staffEntry ? '' : esc(current.name)}" ${residentAttributes}>
          </div>

          <div class="field">
            <label>Date received / submitted</label>
            <input type="date" id="reqDate" value="${today()}" required>
          </div>

          <div class="field span-2">
            <label>Request type</label>
            <select id="reqType" required>
              <option value="">Select a service</option>
              <option>Barangay Clearance</option>
              <option>Certificate of Residency</option>
              <option>Certificate of Indigency</option>
              <option>Barangay ID</option>
              <option>Business Clearance</option>
              <option>Complaint / Concern</option>
              <option>Other</option>
            </select>
          </div>

          <div class="field span-2">
            <label>Request description</label>
            <textarea id="reqDesc" required minlength="8" placeholder="Briefly explain the purpose of your request or concern..."></textarea>
          </div>
        </div>

        <button class="btn btn-primary">Submit request</button>
      </form>
    </div>`;
}



async function submitRequest(event) {
  event.preventDefault();

  const residentName = ($('reqResident')?.value || current.name).trim();
  const requestType = $('reqType').value;
  const requestDate = $('reqDate').value;
  const description = $('reqDesc').value.trim();

  if (!requestType || !requestDate || !description) {
    return toast('Please complete all required fields.');
  }

  // =====================================
  // DEMO MODE
  // =====================================

  if (isDemoSession) {
    const lastNumber = Math.max(
      0,
      ...data.requests.map(
        r => Number(String(r.id).split('-').pop()) || 0
      )
    );

    const id = 'SG-' + new Date().getFullYear() + '-' +
      String(lastNumber + 1).padStart(3, '0');

    data.requests.push({
      id,
      resident: residentName,
      username: current.role === 'resident'
        ? current.username
        : 'staff-record-' + id,
      type: requestType,
      date: requestDate,
      description,
      status: 'Pending',
      updated: today(),
      created: today()
    });

    save();
    toast('Demo request saved locally. Reference: ' + id);

    return go(
      current.role === 'resident' ? 'myrequests' : 'requests'
    );
  }

  // =====================================
  // SUPABASE MODE
  // =====================================

  try {
    let residentId = current.id;

    // =====================================
    // GET RESIDENT PROFILE
    // =====================================

    if (
      ['staff_secretary', 'official_captain'].includes(current.role)
    ) {
      const matches = await supabaseRequest(
        `profiles?full_name=ilike.${encodeURIComponent(residentName)}&select=id,full_name,barangay_id&limit=2`
      );

      if (!matches?.length) {
        return toast('No registered resident with that name was found.');
      }

      if (matches.length > 1) {
        return toast('Multiple residents found. Please verify the resident account.');
      }

      residentId = matches[0].id;
    }

    // =====================================
    // GET RESIDENT BARANGAY ID
    // =====================================

    const residentProfiles = await supabaseRequest(
      `profiles?id=eq.${encodeURIComponent(residentId)}&select=id,barangay_id&limit=1`
    );

    if (!residentProfiles?.length) {
      return toast('Resident profile could not be found.');
    }

    const residentBarangayId = residentProfiles[0].barangay_id;

    if (!residentBarangayId) {
      return toast('Resident has no assigned barangay. Please update the resident profile.');
    }

    // =====================================
    // SAVE SERVICE REQUEST
    // =====================================

    await supabaseRequest('service_requests', {
      method: 'POST',
      body: JSON.stringify({
        resident_id: residentId,
        barangay_id: residentBarangayId,
        service_name: requestType,
        subject: requestType,
        description: description,
        status: 'submitted'
      })
    });

    // =====================================
    // REFRESH REQUEST LIST
    // =====================================

    await loadSupabaseRequests();

    toast('Request saved successfully to Supabase.');

    go(
      current.role === 'resident' ? 'myrequests' : 'requests'
    );

  } catch (error) {
    console.error('Submit request error:', error);
    toast(error.message || 'Unable to save request.');
  }
}



// ---------- Page: Request list ----------

function requestList() {
  const list = page === 'myrequests' ? visibleRequests() : allRequests();

  let title = current.role === 'official_captain' ? 'All Service Requests' : 'Manage Service Requests';
  if (page === 'myrequests') title = 'My Requests';
  if (page === 'history') title = 'Request History';

  let description = 'Search, review, and update service request records.';
  if (current.role === 'resident') description = 'Check the status and details of your submitted requests.';
  if (page === 'history') description = 'Review recorded service requests and their current statuses.';

  const typeOptions = [...new Set(data.requests.map((r) => r.type))]
    .map((type) => `<option>${esc(type)}</option>`)
    .join('');

  return `
    ${pageHead(title, description)}

    <div class="panel">
      <div class="toolbar">
        <input class="search" id="searchBox" placeholder="Search by resident, request ID or type..." oninput="filterTable()">
        <select id="statusFilter" onchange="filterTable()">
          <option value="">All statuses</option>
          <option>Pending</option>
          <option>Under review</option>
          <option>Processing</option>
          <option>Ready for pickup</option>
          <option>Completed</option>
          <option>Rejected</option>
          <option>Cancelled</option>
        </select>
        <select id="typeFilter" onchange="filterTable()">
          <option value="">All request types</option>
          ${typeOptions}
        </select>
      </div>
      <div id="requestTable">${tableHTML(list)}</div>
    </div>`;
}

function filterTable() {
  const query = ($('searchBox')?.value || '').toLowerCase();
  const status = $('statusFilter')?.value || '';
  const type = $('typeFilter')?.value || '';
  const source = page === 'myrequests' ? visibleRequests() : allRequests();

  const filtered = source.filter((r) => {
    const text = [r.id, r.resident, r.type, r.description].join(' ').toLowerCase();
    return (!query || text.includes(query)) && (!status || r.status === status) && (!type || r.type === type);
  });

  $('requestTable').innerHTML = tableHTML(filtered);
}

async function requestHistoryPage() {
  const title = 'Request History';
  const description = 'Review the recorded submission and status changes for service requests.';
  if (isDemoSession) {
    return `${pageHead(title, description)}<div class="panel"><div class="empty"><b>Demo history is not connected to Supabase</b><p>Log in with an approved account to view database-backed request history.</p></div></div>`;
  }
  try {
    const rows = await supabaseRequest(
      'request_history?select=id,request_id,status,note,created_at&order=created_at.desc'
    );
    if (!rows?.length) {
      return `${pageHead(title, description)}<div class="panel"><div class="empty"><b>No request history yet</b><p>History entries will appear when requests are submitted or their status changes.</p></div></div>`;
    }
    const html = rows.map(row => `
      <tr>
        <td>${new Date(row.created_at).toLocaleString()}</td>
        <td><b>${esc(String(row.request_id).slice(0, 8).toUpperCase())}</b></td>
        <td>${statusTag(row.status)}</td>
        <td>${esc(row.note || 'Status recorded')}</td>
      </tr>`).join('');
    return `${pageHead(title, description)}
      <div class="panel table-wrap"><table>
        <thead><tr><th>Date and time</th><th>Request reference</th><th>Status</th><th>Activity</th></tr></thead>
        <tbody>${html}</tbody>
      </table></div>`;
  } catch (error) {
    console.error('Could not load request history:', error);
    return `${pageHead(title, description)}<div class="panel"><div class="empty"><b>Unable to load request history</b><p>${esc(error.message || 'Please try again.')}</p></div></div>`;
  }
}

// ---------- Request details modal ----------

function showDetails(id) {
  selectedId = id;
  const r = data.requests.find((request) => request.id === id);
  if (!r) return;

  // Only staff / secretary can change the status
  const canUpdate = current.role === 'staff_secretary';

  const statusOptions = Object.keys(FRONTEND_STATUS_VALUES)
    .map((status) => `<option value="${FRONTEND_STATUS_VALUES[status]}" ${(isDemoSession ? displayStatus(r.status) === status : r.dbStatus === FRONTEND_STATUS_VALUES[status]) ? 'selected' : ''}>${status}</option>`)
    .join('');

  const updateSection = canUpdate
    ? `
      <div class="update-box">
        <h3>Update request status</h3>
        <div class="field">
          <label>Approved status options</label>
          <select id="newStatus">${statusOptions}</select>
        </div>
        <button class="btn btn-primary" onclick="updateStatus()">Save status update</button>
      </div>`
    : '';

  $('modalRoot').innerHTML = `
    <div class="modal-backdrop" onclick="if (event.target === this) closeModal()">
      <div class="modal">
        <div class="modal-head">
          <h2>Request details</h2>
          <button class="close" onclick="closeModal()">×</button>
        </div>
        <div class="detail-grid">
          ${detailItem('Request ID', r.id)}
          ${detailItem('Current status', statusTag(r.status))}
          ${detailItem('Resident name', esc(r.resident))}
          ${detailItem('Request type', esc(r.type))}
          ${detailItem('Date received', r.date)}
          ${detailItem('Last updated', r.updated)}
          ${detailItem('Request description', esc(r.description), 'span-2')}
        </div>
        ${updateSection}
      </div>
    </div>`;
}

async function updateStatus() {
  const request = data.requests.find(r => r.id === selectedId);
  if (!request) return;
  const newStatus = $('newStatus').value;

  if (isDemoSession) {
    request.status = displayStatus(newStatus);
    request.dbStatus = newStatus;
    request.updated = today();
    save();
    closeModal();
    render();
    return toast('Demo status updated locally.');
  }

  try {
    await supabaseRequest(`service_requests?id=eq.${encodeURIComponent(request.uuid)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: newStatus })
    });
    await loadSupabaseRequests();
    closeModal();
    render();
    toast('Request status updated in Supabase.');
  } catch (error) {
    toast(error.message || 'Unable to update request status.');
  }
}
function closeModal() {
  $('modalRoot').innerHTML = '';
}

// ---------- Page: Reports ----------

function reports() {
  const list = allRequests();
  const total = list.length;
  const types = [...new Set(list.map((r) => r.type))];

  const typeRows = types
    .map((type) => {
      const count = list.filter((r) => r.type === type).length;
      const percent = total ? (count / total) * 100 : 0;
      return `
        <div class="type-row">
          <div class="type-label">
            <b>${esc(type)}</b>
            <span>${count} request(s)</span>
          </div>
          <div class="bar">
            <div class="bar-fill" style="width: ${percent}%"></div>
          </div>
        </div>`;
    })
    .join('');

  return `
    ${pageHead('Service Request Summary', 'A summary of barangay service requests and their current statuses.')}

    <section class="grid stats">
      ${statCard('Total requests', total, '▤', 'All recorded requests')}
      ${statCard('Pending', countStatus(list, 'Pending'), '◷', 'Awaiting action')}
      ${statCard('Processing', countStatus(list, 'Processing'), '↻', 'In progress')}
      ${statCard('Completed', countStatus(list, 'Completed'), '✓', 'Finished requests')}
    </section>

    <div class="panel">
      <div class="panel-head">
        <h3>Requests by service type</h3>
        <span class="muted">${types.length} categories</span>
      </div>
      ${typeRows || '<div class="empty">No records yet.</div>'}
    </div>

    <div class="panel">
      <div class="panel-head">
        <h3>Current request records</h3>
        <button class="btn btn-light" onclick="go('requests')">View records</button>
      </div>
      ${tableHTML(list.slice(0, 8))}
    </div>`;
}

// ---------- Startup ----------

// Local data is retained only for the optional demo mode.
if (!localStorage.getItem(KEY)) save();
restoreSupabaseSession();
