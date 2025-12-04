import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import { getAuth, signInAnonymously, signInWithCustomToken, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import { getFirestore, doc, setDoc, getDoc } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";
import { setLogLevel } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

// Enable debug logging
setLogLevel('Debug');

// --- Global Initialization ---
const firebaseConfig = JSON.parse(typeof __firebase_config !== 'undefined' ? __firebase_config : '{}');
const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

let userId = null; // Will be set after successful authentication

// --- DOM Elements ---
const stepAuth = document.getElementById('step-auth');
const stepSetup = document.getElementById('step-setup');
const dynamicTitle = document.getElementById('dynamic-title');
const dynamicSubtitle = document.getElementById('dynamic-subtitle');

// Step 1 Elements
const authTabs = document.querySelectorAll('.auth-tab');
const authForms = document.querySelectorAll('.auth-form');
const signInForm = document.getElementById('signin-form');
const createAccountForm = document.getElementById('create-account-form');
const signInError = document.getElementById('signin-error');
const signUpError = document.getElementById('signup-error');

// Step 2 Elements
const typeButtons = document.querySelectorAll('.type-btn');
const accountSetupForm = document.getElementById('account-setup-form');
const memberAddField = document.querySelector('.member-add-field');
const companyNameInput = document.getElementById('company-name');
const companyNameLabel = document.querySelector('label[for="company-name"]');
const newMemberInput = document.getElementById('new-member-input');
const addMemberButton = document.querySelector('.add-member-btn');
const membersListContainer = document.querySelector('.added-members-list');

// --- State Variables (Step 2) ---
let selectedAccountType = 'Personal';
let addedMembers = [];

// ===========================================
// 1. Authentication and Setup Check
// ===========================================

/**
 * Checks if the user has completed the detailed setup.
 * @param {string} uid The Firebase user ID.
 * @returns {Promise<boolean>} True if setup is complete.
 */
async function checkSetupStatus(uid) {
    const userDocRef = doc(db, 'artifacts', appId, 'users', uid, 'data', 'setup');
    try {
        const docSnap = await getDoc(userDocRef);
        if (docSnap.exists() && docSnap.data().initialSetupComplete) {
            console.log("User setup complete. Redirecting.");
            window.location.href = 'dashboard.html';
            return true;
        }
    } catch (e) {
        console.error("Error checking setup status:", e);
    }
    return false;
}

/**
 * Handles the application's initial authentication and routing.
 */
async function handleAuth() {
    try {
        const token = typeof __initial_auth_token !== 'undefined' ? __initial_auth_token : null;
        let userCredential;

        if (token) {
            userCredential = await signInWithCustomToken(auth, token);
        } else {
            userCredential = await signInAnonymously(auth);
        }

        userId = userCredential.user.uid;
        console.log("Auth success. User ID:", userId);

        // Check if setup is already done for this user
        await checkSetupStatus(userId);

        // If checkSetupStatus didn't redirect, stay on the Auth step to prompt login/signup or setup
        stepAuth.classList.add('active');

    } catch (error) {
        console.error("Firebase Auth error:", error.message);
        stepAuth.classList.add('active'); // Still show auth screen on error
    }
}

// ===========================================
// 2. Navigation & Tab Switching
// ===========================================

authTabs.forEach(tab => {
    tab.addEventListener('click', () => {
        authTabs.forEach(t => t.classList.remove('active'));
        authForms.forEach(f => f.classList.remove('active'));
        tab.classList.add('active');
        const action = tab.getAttribute('data-action');
        document.getElementById(`${action}-form`).classList.add('active');
        signInError.textContent = '';
        signUpError.textContent = '';
    });
});

function goToSetupStep(email) {
    stepAuth.classList.remove('active');
    stepSetup.classList.add('active');
    dynamicTitle.textContent = 'Finalize Your Account';
    dynamicSubtitle.textContent = `Welcome ${email}. Please choose your account type and currency.`;
    updateConditionalFields(selectedAccountType);
}

// ===========================================
// 3. Step 1: Sign In / Create Account Submissions
// ===========================================

signInForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    signInError.textContent = '';
    const email = document.getElementById('signin-email').value;
    const password = document.getElementById('signin-password').value;

    try {
        const userCredential = await signInWithEmailAndPassword(auth, email, password);
        userId = userCredential.user.uid;
        await checkSetupStatus(userId);
        // If setup is not complete, we fall through to the Auth step, which is fine, 
        // as the user should already have their account configuration.
        window.location.href = 'dashboard.html';
    } catch (error) {
        console.error("Sign In Error:", error);
        signInError.textContent = 'Sign In failed. Check email and password, or create an account.';
    }
});

createAccountForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    signUpError.textContent = '';
    const email = document.getElementById('signup-email').value;
    const password = document.getElementById('signup-password').value;

    if (password.length < 6) {
        signUpError.textContent = 'Password must be at least 6 characters.';
        return;
    }

    try {
        const userCredential = await createUserWithEmailAndPassword(auth, email, password);
        userId = userCredential.user.uid;
        // Proceed to detailed setup after successful Firebase account creation
        goToSetupStep(email);

    } catch (error) {
        console.error("Sign Up Error:", error);
        signUpError.textContent = 'Account creation failed. (Perhaps email already in use).';
    }
});


// ===========================================
// 4. Step 2: Detailed Setup Logic (UI & State)
// ===========================================

function updateConditionalFields(type) {
    addedMembers = [];
    displayMembers(); 

    // Hide everything by default
    memberAddField.style.display = 'none';
    companyNameInput.style.display = 'none';
    companyNameLabel.style.display = 'none';

    if (type === 'Family') {
        memberAddField.style.display = 'block';
        memberAddField.querySelector('label').textContent = '+ Add Family Member (Email/ID)';
    } else if (type === 'Business') {
        memberAddField.style.display = 'block';
        memberAddField.querySelector('label').textContent = '+ Add Team Member (Email/ID)';
        companyNameInput.style.display = 'block';
        companyNameLabel.style.display = 'block';
    }
}

// Account Type Button Handler 
typeButtons.forEach(button => {
    button.addEventListener('click', () => {
        typeButtons.forEach(btn => btn.classList.remove('active'));
        button.classList.add('active');
        selectedAccountType = button.getAttribute('data-type');
        updateConditionalFields(selectedAccountType);
    });
});

// Member Management (Display, Add, Remove)
function displayMembers() {
    membersListContainer.innerHTML = ''; 
    
    if (addedMembers.length > 0) {
        const ul = document.createElement('ul');
        addedMembers.forEach((member, index) => {
            const li = document.createElement('li');
            li.innerHTML = `<span>${member}</span><button type="button" class="remove-member-btn" data-index="${index}">&#x2715;</button>`;
            ul.appendChild(li);
        });
        membersListContainer.appendChild(ul);
    }
}

function addMemberHandler() {
    const memberName = newMemberInput.value.trim();
    if (memberName && !addedMembers.includes(memberName)) {
        addedMembers.push(memberName);
        newMemberInput.value = ''; 
        displayMembers();
    } else if (memberName) {
        alert('This member has already been added.');
    }
}

function removeMemberHandler(event) {
    if (event.target.classList.contains('remove-member-btn')) {
        const indexToRemove = parseInt(event.target.getAttribute('data-index'));
        addedMembers.splice(indexToRemove, 1); 
        displayMembers();
    }
}

addMemberButton.addEventListener('click', addMemberHandler);
membersListContainer.addEventListener('click', removeMemberHandler);


// ===========================================
// 5. Step 2: Final Submission and Firebase Save
// ===========================================

accountSetupForm.addEventListener('submit', async (event) => {
    event.preventDefault();

    if (!userId) {
        alert('Authentication error. Please refresh and try signing up again.');
        return;
    }

    if (selectedAccountType === 'Business' && !companyNameInput.value.trim()) {
        alert('Please enter the Company Name for a Business account.');
        return;
    }
    
    const setupData = {
        accountType: selectedAccountType,
        accountName: document.getElementById('account-name').value,
        baseCurrency: document.getElementById('base-currency').value,
        members: (selectedAccountType !== 'Personal' ? addedMembers : []),
        companyName: (selectedAccountType === 'Business' ? companyNameInput.value : null),
        initialSetupComplete: true, 
        setupDate: new Date().toISOString()
    };
    
    const userDocRef = doc(db, 'artifacts', appId, 'users', userId, 'data', 'setup');

    try {
        // Save setup data to Firestore
        await setDoc(userDocRef, setupData);
        console.log('Setup data saved to Firestore. Redirecting to dashboard.');
        window.location.href = 'dashboard.html';

    } catch (e) {
        console.error('Error saving data to Firestore:', e);
        alert('Could not save setup data. Please check console.');
    }
});


// --- Initializer ---
document.addEventListener('DOMContentLoaded', () => {
    handleAuth();
});