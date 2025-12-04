import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import { getAuth, signInAnonymously, signInWithCustomToken, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import { getFirestore, doc, collection, onSnapshot, query, setDoc, deleteDoc, getDoc } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";
import { setLogLevel } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

setLogLevel('Debug');

// --- Global Initialization ---
const firebaseConfig = JSON.parse(typeof __firebase_config !== 'undefined' ? __firebase_config : '{}');
const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

let userId = null;
let setupData = null; 
let allTransactions = []; // Holds the master list of all transactions
let isAuthReady = false;

// --- DOM Elements ---
const transactionsContainer = document.getElementById('transactions-container');
const searchInput = document.getElementById('search-transactions');
const categoryFilter = document.getElementById('category-filter');
const typeFilter = document.getElementById('type-filter');
const downloadButton = document.getElementById('download-btn');
const signOutLink = document.getElementById('sign-out-link-trans');
const userAccountName = document.getElementById('user-account-name-trans');

// Modal Elements (prefixed with -trans to avoid ID conflicts if this page runs standalone)
const modal = document.getElementById('addTransactionModal');
const transactionForm = document.getElementById('transaction-form-trans');
const deleteButton = document.getElementById('delete-transaction-btn');
const modalTitle = document.getElementById('modal-title');

// Define transaction categories
const TRANSACTION_CATEGORIES = [
    { value: 'salary', label: 'Salary', type: 'income' },
    { value: 'freelance', label: 'Freelance', type: 'income' },
    { value: 'food', label: 'Food & Drink', type: 'expense' },
    { value: 'rent', label: 'Rent/Mortgage', type: 'expense' },
    { value: 'transport', label: 'Transportation', type: 'expense' },
    { value: 'utilities', label: 'Utilities', type: 'expense' },
    { value: 'entertainment', label: 'Entertainment', type: 'expense' },
    { value: 'other', label: 'Other', type: 'both' }
];

// ===========================================
// 1. Firebase Authentication
// ===========================================

onAuthStateChanged(auth, async (user) => {
    if (user) {
        userId = user.uid;
        isAuthReady = true;
        console.log("Auth State Changed. User ID:", userId);

        await checkSetupStatusAndLoadFilters();
        if (setupData) {
            startFirestoreListeners();
        }

    } else {
        isAuthReady = true;
        userId = null;
        console.log("No user logged in. Redirecting to auth_setup.");
        window.location.href = 'auth_setup.html';
    }
});

async function checkSetupStatusAndLoadFilters() {
    const userDocRef = doc(db, 'artifacts', appId, 'users', userId, 'data', 'setup');
    try {
        const docSnap = await getDoc(userDocRef);
        if (docSnap.exists() && docSnap.data().initialSetupComplete) {
            setupData = docSnap.data();
            userAccountName.textContent = setupData.accountType || 'Personal';
            populateFilters(categoryFilter);
        } else {
            console.log("Setup incomplete. Redirecting to setup.");
            window.location.href = 'auth_setup.html';
        }
    } catch (e) {
        console.error("Error checking setup status:", e);
    }
}

signOutLink.addEventListener('click', async (e) => {
    e.preventDefault();
    try {
        await signOut(auth);
    } catch (error) {
        console.error("Sign Out Error:", error);
    }
});

// ===========================================
// 2. Firestore Real-time Listener & Data Processing
// ===========================================

function startFirestoreListeners() {
    if (!userId) return;

    const transactionsCollectionRef = collection(db, 'artifacts', appId, 'users', userId, 'data');
    
    onSnapshot(transactionsCollectionRef, (snapshot) => {
        allTransactions = [];
        snapshot.forEach(doc => {
            const data = doc.data();
            allTransactions.push({ id: doc.id, ...data, date: data.date }); // date is ISO string
        });
        filterAndRender();
    }, (error) => {
        console.error("Error listening to transactions:", error);
        transactionsContainer.innerHTML = '<p class="error-message">Could not load transactions.</p>';
    });
}

function formatCurrency(amount) {
    const currency = setupData?.baseCurrency || 'USD';
    return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: currency,
    }).format(amount);
}


// ===========================================
// 3. Filtering and Rendering
// ===========================================

function populateFilters(selectEl) {
    selectEl.innerHTML = '<option value="all">All Categories</option>';
    TRANSACTION_CATEGORIES.forEach(cat => {
        const option = document.createElement('option');
        option.value = cat.value;
        option.textContent = cat.label;
        selectEl.appendChild(option);
    });
}

function filterAndRender() {
    const searchValue = searchInput.value.toLowerCase();
    const categoryValue = categoryFilter.value;
    const typeValue = typeFilter.value;

    let filteredTransactions = allTransactions.filter(t => {
        const matchesSearch = t.description.toLowerCase().includes(searchValue) || 
                              t.category.toLowerCase().includes(searchValue);
        
        const matchesCategory = categoryValue === 'all' || t.category === categoryValue;
        
        const matchesType = typeValue === 'all' || t.type === typeValue;

        return matchesSearch && matchesCategory && matchesType;
    });

    // Sort by date (newest first)
    filteredTransactions.sort((a, b) => new Date(b.date) - new Date(a.date));
    
    renderTransactions(filteredTransactions);
}

function renderTransactions(transactionsToDisplay) {
    transactionsContainer.innerHTML = ''; 

    if (transactionsToDisplay.length === 0) {
        transactionsContainer.innerHTML = '<p class="loading-message">No transactions match your current filters.</p>';
        return;
    }

    transactionsToDisplay.forEach(item => {
        const itemClass = item.type;
        const formattedAmount = formatCurrency(item.amount);
        const formattedDate = new Date(item.date).toLocaleDateString('en-US');
        const icon = TRANSACTION_CATEGORIES.find(c => c.value === item.category)?.icon || (item.type === 'income' ? 'payments' : 'shopping_cart');

        const itemEl = document.createElement('div');
        itemEl.className = `transaction-item-full ${itemClass}`;
        itemEl.innerHTML = `
            <div class="col-description">
                <span class="material-icons transaction-icon" style="background-color: var(--${itemClass}-color);">${icon}</span>
                ${item.description}
            </div>
            <div class="col-category">${item.category.charAt(0).toUpperCase() + item.category.slice(1)}</div>
            <div class="col-amount" style="color: var(--${itemClass}-color); font-weight: 600;">
                ${item.type === 'income' ? '+' : '-'} ${formattedAmount}
            </div>
            <div class="col-date">${formattedDate}</div>
            <div class="col-actions">
                <span class="material-icons edit-icon" data-action="edit" data-id="${item.id}">edit</span>
            </div>
        `;
        transactionsContainer.appendChild(itemEl);
    });
}

// Attach event listeners for filtering
searchInput.addEventListener('input', filterAndRender);
categoryFilter.addEventListener('change', filterAndRender);
typeFilter.addEventListener('change', filterAndRender);

// ===========================================
// 4. Modal and CRUD Operations
// ===========================================

window.openModal = function(id) {
    document.getElementById(id).classList.add('show');
}

window.closeModal = function(id) {
    document.getElementById(id).classList.remove('show');
    transactionForm.reset();
    deleteButton.style.display = 'none';
    modalTitle.textContent = 'Add New Transaction';
}

function loadTransactionForEdit(id) {
    const transaction = allTransactions.find(t => t.id === id);
    if (!transaction) return;

    modalTitle.textContent = 'Edit Transaction';
    deleteButton.style.display = 'block'; 

    document.getElementById('transaction-id-trans').value = transaction.id;
    document.getElementById('amount-trans').value = transaction.amount;
    document.getElementById('description-trans').value = transaction.description;
    document.getElementById('category-trans').value = transaction.category;
    document.getElementById('date-trans').value = transaction.date.split('T')[0]; // Format for date input

    // Set active type button
    document.querySelectorAll('#addTransactionModal .type-select-btn').forEach(b => {
        b.classList.remove('active');
        if (b.getAttribute('data-type') === transaction.type) {
            b.classList.add('active');
        }
    });

    openModal('addTransactionModal');
}

// Listener for Edit icon clicks
transactionsContainer.addEventListener('click', (e) => {
    if (e.target.classList.contains('edit-icon')) {
        const id = e.target.getAttribute('data-id');
        loadTransactionForEdit(id);
    }
});

// Save/Update Transaction
transactionForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!userId) { alert('Authentication failed.'); return; }

    const id = document.getElementById('transaction-id-trans').value || crypto.randomUUID();
    const type = document.querySelector('#addTransactionModal .type-select-btn.active').getAttribute('data-type');
    const amount = parseFloat(document.getElementById('amount-trans').value);
    const description = document.getElementById('description-trans').value;
    const category = document.getElementById('category-trans').value;
    const date = document.getElementById('date-trans').value;

    const transaction = {
        type,
        amount,
        description,
        category,
        date: new Date(date).toISOString(),
        createdAt: new Date().toISOString()
    };

    const docRef = doc(db, 'artifacts', appId, 'users', userId, 'data', id);

    try {
        await setDoc(docRef, transaction, { merge: true });
        closeModal('addTransactionModal');
    } catch (error) {
        console.error("Error saving/updating transaction:", error);
        alert('Failed to save transaction.');
    }
});

// Delete Transaction
deleteButton.addEventListener('click', async () => {
    const id = document.getElementById('transaction-id-trans').value;
    if (!id) return;

    if (window.confirm('Are you sure you want to delete this transaction?')) {
        const docRef = doc(db, 'artifacts', appId, 'users', userId, 'data', id);
        try {
            await deleteDoc(docRef);
            closeModal('addTransactionModal');
        } catch (error) {
            console.error("Error deleting transaction:", error);
            alert('Failed to delete transaction.');
        }
    }
});


// ===========================================
// 5. Download CSV Feature
// ===========================================

function convertToCSV(data) {
    const headers = ["ID", "Type", "Amount", "Description", "Category", "Date", "Created At"];
    const csvRows = [];
    csvRows.push(headers.join(','));

    for (const item of data) {
        const values = [
            item.id,
            item.type,
            item.amount,
            `"${item.description.replace(/"/g, '""')}"`, // Handle commas/quotes in description
            item.category,
            item.date,
            item.createdAt
        ];
        csvRows.push(values.join(','));
    }
    return csvRows.join('\n');
}

downloadButton.addEventListener('click', () => {
    if (allTransactions.length === 0) {
        alert('No transactions to download.');
        return;
    }
    const csvData = convertToCSV(allTransactions);
    const blob = new Blob([csvData], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `finance_tracker_export_${new Date().toISOString().slice(0, 10)}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
});