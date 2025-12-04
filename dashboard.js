import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import { getAuth, signInAnonymously, signInWithCustomToken, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import { getFirestore, doc, collection, onSnapshot, query, setDoc, deleteDoc, orderBy, limit } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";
import { setLogLevel } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

setLogLevel('Debug');

// --- Global Initialization ---
const firebaseConfig = JSON.parse(typeof __firebase_config !== 'undefined' ? __firebase_config : '{}');
const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

let userId = null;
let setupData = null; // To store account name and currency
let currentTransactions = [];
let isAuthReady = false;
let chatHistory = [];
const GEMINI_MODEL = 'gemini-2.5-flash-preview-09-2025';

// --- DOM Elements ---
const welcomeMessage = document.getElementById('welcome-message');
const userAccountName = document.getElementById('user-account-name');
const totalBalanceEl = document.getElementById('total-balance');
const monthlyIncomeEl = document.getElementById('monthly-income');
const monthlyExpenseEl = document.getElementById('monthly-expense');
const latestTransactionsList = document.getElementById('latest-transactions-list');
const signOutLink = document.getElementById('sign-out-link');
const chatMessagesEl = document.getElementById('chat-messages');
const chatInput = document.getElementById('chat-input');
const chatSendBtn = document.getElementById('chat-send-btn');
const modal = document.getElementById('addTransactionModal');
const transactionForm = document.getElementById('transaction-form');
const categorySelect = document.getElementById('category');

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

        // 1. Check Setup
        await checkSetupStatusAndRedirect();
        
        // 2. Start Listeners
        if (setupData) {
            startFirestoreListeners();
            populateCategorySelect();
        }

    } else {
        isAuthReady = true;
        userId = null;
        console.log("No user logged in. Redirecting to auth_setup.");
        window.location.href = 'auth_setup.html';
    }
});

async function checkSetupStatusAndRedirect() {
    const userDocRef = doc(db, 'artifacts', appId, 'users', userId, 'data', 'setup');
    try {
        const docSnap = await getDoc(userDocRef);
        if (docSnap.exists() && docSnap.data().initialSetupComplete) {
            setupData = docSnap.data();
            console.log("Setup data loaded:", setupData);
            updateUIWithSetupData();
        } else {
            console.log("Setup incomplete. Redirecting to setup.");
            window.location.href = 'auth_setup.html';
        }
    } catch (e) {
        console.error("Error checking setup status:", e);
        // Fallback to setup page if critical data cannot be loaded
        window.location.href = 'auth_setup.html';
    }
}

function updateUIWithSetupData() {
    const userName = setupData.accountName || 'Financial Guru';
    welcomeMessage.textContent = `Welcome back, ${userName}!`;
    userAccountName.textContent = setupData.accountType || 'Personal';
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
// 2. Firestore Real-time Listeners
// ===========================================

function startFirestoreListeners() {
    if (!userId) return;

    // Transactions Listener
    const transactionsCollectionRef = collection(db, 'artifacts', appId, 'users', userId, 'data');
    const q = query(transactionsCollectionRef, orderBy('date', 'desc'), limit(5)); // Only show 5 latest
    
    onSnapshot(q, (snapshot) => {
        currentTransactions = [];
        snapshot.forEach(doc => {
            const data = doc.data();
            currentTransactions.push({ id: doc.id, ...data, date: new Date(data.date) });
        });
        updateDashboardMetrics();
        renderLatestTransactions();
        
        // Also update the full set of transactions for the chat context
        getEntireTransactionHistoryForChatContext();
    }, (error) => {
        console.error("Error listening to transactions:", error);
        latestTransactionsList.innerHTML = '<p class="error-message">Could not load transactions.</p>';
    });
}

// ===========================================
// 3. Dashboard Data Processing and UI Update
// ===========================================

function formatCurrency(amount) {
    const currency = setupData?.baseCurrency || 'USD';
    return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: currency,
    }).format(amount);
}

function updateDashboardMetrics() {
    if (!currentTransactions.length) {
        totalBalanceEl.textContent = formatCurrency(0);
        monthlyIncomeEl.textContent = formatCurrency(0);
        monthlyExpenseEl.textContent = formatCurrency(0);
        return;
    }

    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();

    let totalBalance = 0;
    let monthlyIncome = 0;
    let monthlyExpense = 0;

    currentTransactions.forEach(t => {
        const amount = parseFloat(t.amount);
        if (t.type === 'income') {
            totalBalance += amount;
        } else {
            totalBalance -= amount;
        }

        const transactionDate = new Date(t.date);
        if (transactionDate.getMonth() === currentMonth && transactionDate.getFullYear() === currentYear) {
            if (t.type === 'income') {
                monthlyIncome += amount;
            } else {
                monthlyExpense += amount;
            }
        }
    });

    totalBalanceEl.textContent = formatCurrency(totalBalance);
    monthlyIncomeEl.textContent = formatCurrency(monthlyIncome);
    monthlyExpenseEl.textContent = formatCurrency(monthlyExpense);
}

function renderLatestTransactions() {
    latestTransactionsList.innerHTML = '';
    
    if (currentTransactions.length === 0) {
        latestTransactionsList.innerHTML = '<p class="loading-message">No transactions found. Click "Add Transaction" to start.</p>';
        return;
    }

    // Only display the first 5 transactions
    const displayItems = currentTransactions.slice(0, 5);

    displayItems.forEach(item => {
        const itemClass = item.type;
        const formattedAmount = formatCurrency(item.amount);
        const formattedDate = new Date(item.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        
        const icon = TRANSACTION_CATEGORIES.find(c => c.value === item.category)?.icon || (item.type === 'income' ? 'payments' : 'shopping_cart');

        const transactionHTML = `
            <div class="transaction-item ${itemClass}">
                <div class="icon-text">
                    <span class="material-icons transaction-icon">${icon}</span>
                    <div>
                        <div class="item-name">${item.description}</div>
                        <div class="item-category">${item.category.charAt(0).toUpperCase() + item.category.slice(1)}</div>
                    </div>
                </div>
                <div class="item-details">
                    <div class="item-amount">${item.type === 'income' ? '+' : '-'} ${formattedAmount}</div>
                    <div class="item-date">${formattedDate}</div>
                </div>
            </div>
        `;
        latestTransactionsList.innerHTML += transactionHTML;
    });
}

// ===========================================
// 4. Transaction Modal and CRUD
// ===========================================

function populateCategorySelect() {
    categorySelect.innerHTML = '';
    TRANSACTION_CATEGORIES.forEach(cat => {
        const option = document.createElement('option');
        option.value = cat.value;
        option.textContent = cat.label;
        categorySelect.appendChild(option);
    });
}

window.openModal = function(id) {
    document.getElementById(id).classList.add('show');
}

window.closeModal = function(id) {
    document.getElementById(id).classList.remove('show');
    transactionForm.reset();
    document.getElementById('modal-title').textContent = 'Add New Transaction';
    document.getElementById('transaction-id').value = '';
    document.querySelector('.type-select-btn[data-type="expense"]').classList.add('active');
    document.querySelector('.type-select-btn[data-type="income"]').classList.remove('active');
}

document.querySelectorAll('.type-select-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
        document.querySelectorAll('.type-select-btn').forEach(b => b.classList.remove('active'));
        e.target.classList.add('active');
    });
});

transactionForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!userId) { alert('Authentication failed.'); return; }

    const type = document.querySelector('.type-select-btn.active').getAttribute('data-type');
    const amount = parseFloat(document.getElementById('amount').value);
    const description = document.getElementById('description').value;
    const category = document.getElementById('category').value;
    const date = document.getElementById('date').value;
    const transactionId = document.getElementById('transaction-id').value || crypto.randomUUID();

    const transaction = {
        type,
        amount,
        description,
        category,
        date: new Date(date).toISOString(), // Store as ISO string
        createdAt: new Date().toISOString()
    };

    const docRef = doc(db, 'artifacts', appId, 'users', userId, 'data', transactionId);

    try {
        await setDoc(docRef, transaction, { merge: true });
        console.log("Transaction saved with ID: ", transactionId);
        closeModal('addTransactionModal');
    } catch (error) {
        console.error("Error saving transaction:", error);
        alert('Failed to save transaction.');
    }
});


// ===========================================
// 5. AI Helper (Gemini API)
// ===========================================

let fullTransactionContext = '';

async function getEntireTransactionHistoryForChatContext() {
    if (!userId) return;

    // Use a simpler query for all data for the AI context
    const transactionsCollectionRef = collection(db, 'artifacts', appId, 'users', userId, 'data');
    try {
        const snapshot = await new Promise((resolve, reject) => {
            // Fetch non-realtime snapshot for static chat context
            onSnapshot(transactionsCollectionRef, resolve, reject); 
        });

        const transactions = [];
        snapshot.forEach(doc => {
            const data = doc.data();
            transactions.push({ id: doc.id, ...data, date: new Date(data.date).toDateString() });
        });

        // Generate a concise context string for the AI
        fullTransactionContext = transactions.map(t => 
            `${t.type.toUpperCase()}: ${t.description} - ${formatCurrency(t.amount)} in ${t.category} on ${t.date}`
        ).join('; ');

        if (fullTransactionContext) {
            console.log("AI Context loaded with transactions.");
        }
    } catch (e) {
        console.error("Failed to fetch full transaction history for AI:", e);
        fullTransactionContext = "No financial data available.";
    }
}

function appendMessage(sender, text) {
    const msgDiv = document.createElement('div');
    msgDiv.className = `chat-message ${sender}-message`;
    msgDiv.textContent = text;
    chatMessagesEl.appendChild(msgDiv);
    chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight; // Scroll to bottom
}

async function callGeminiAPI(userQuery) {
    const apiKey = ""; 
    const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${apiKey}`;

    const systemPrompt = `You are a friendly and helpful AI Financial Analyst. Analyze the user's query based on their financial data provided below. Give actionable advice or insightful summaries. The user's primary currency is ${setupData?.baseCurrency || 'USD'}.
    
    --- USER FINANCIAL DATA CONTEXT ---
    ${fullTransactionContext}
    --- END CONTEXT ---`;
    
    const payload = {
        contents: [{ parts: [{ text: userQuery }] }],
        tools: [{ "google_search": {} }], // Enable grounding for general finance questions
        systemInstruction: { parts: [{ text: systemPrompt }] },
    };

    let response = null;
    let retries = 0;
    const maxRetries = 3;

    while (retries < maxRetries) {
        try {
            const fetchResponse = await fetch(apiUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (!fetchResponse.ok) {
                if (fetchResponse.status === 429) {
                    throw new Error('Rate limit exceeded. Retrying.');
                }
                throw new Error(`HTTP error! status: ${fetchResponse.status}`);
            }

            response = await fetchResponse.json();
            break; // Success

        } catch (error) {
            retries++;
            if (retries >= maxRetries) {
                console.error("Gemini API failed after multiple retries.", error);
                appendMessage('bot', 'Sorry, I am having trouble connecting to my brain right now. Please try again in a moment.');
                return;
            }
            const delay = Math.pow(2, retries) * 1000; // Exponential backoff
            await new Promise(resolve => setTimeout(resolve, delay));
        }
    }

    if (response) {
        const text = response.candidates?.[0]?.content?.parts?.[0]?.text;
        appendMessage('bot', text || "I couldn't generate a response. Please try rephrasing your question.");
    }
}

chatSendBtn.addEventListener('click', () => {
    const userQuery = chatInput.value.trim();
    if (!userQuery) return;

    appendMessage('user', userQuery);
    chatInput.value = '';
    chatSendBtn.disabled = true;

    // Add a temporary 'typing' message
    const thinkingMessage = document.createElement('div');
    thinkingMessage.className = 'chat-message bot-message thinking';
    thinkingMessage.textContent = 'Thinking...';
    chatMessagesEl.appendChild(thinkingMessage);

    callGeminiAPI(userQuery).finally(() => {
        // Remove 'thinking' message and re-enable button
        thinkingMessage.remove();
        chatSendBtn.disabled = false;
    });
});

chatInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        e.preventDefault();
        chatSendBtn.click();
    }
});