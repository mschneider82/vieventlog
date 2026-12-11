package main

import (
	"encoding/json"
	"html/template"
	"log"
	"net/http"
	"time"
)

// ============================================================================
// Template Data Structures
// ============================================================================

// TemplateData holds common data passed to all templates
type TemplateData struct {
	Version string
	Commit  string
	Date    string
	// Page is the key of the active navigation entry (see templates/partials/shell.html)
	Page string
	// CredentialsInKeyring is false in builds without keyring (tag nokeyring): a login on
	// the login page then lasts until the next restart only.
	CredentialsInKeyring bool
}

// newTemplateData creates a new TemplateData with version information
func newTemplateData() TemplateData {
	return TemplateData{
		Version:              version,
		Commit:               commit,
		Date:                 date,
		CredentialsInKeyring: credentialsInKeyring,
	}
}

// renderPage renders a page template together with the shared partials (head, navigation)
func renderPage(w http.ResponseWriter, name, page string) {
	tmpl, err := template.ParseFS(pagesFS, "templates/partials/*.html", "templates/"+name)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	data := newTemplateData()
	data.Page = page
	if err := tmpl.ExecuteTemplate(w, name, data); err != nil {
		log.Printf("Error rendering %s: %v\n", name, err)
	}
}

// ============================================================================
// Page Handlers
// ============================================================================

// indexHandler serves the overview as start page. The event log, the start page
// of earlier versions, is available at /events.
func indexHandler(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path != "/" {
		http.NotFound(w, r)
		return
	}

	// The login page is only needed while no ViCare access is known at all: neither the
	// credentials of earlier versions nor an account of the account list
	if currentCreds == nil && !hasAccounts() {
		http.Redirect(w, r, "/login", http.StatusSeeOther)
		return
	}

	renderPage(w, "overview.html", "overview")
}

func overviewPageHandler(w http.ResponseWriter, r *http.Request) {
	renderPage(w, "overview.html", "overview")
}

func eventsPageHandler(w http.ResponseWriter, r *http.Request) {
	renderPage(w, "index.html", "events")
}

func loginPageHandler(w http.ResponseWriter, r *http.Request) {
	renderPage(w, "login.html", "login")
}

func dashboardPageHandler(w http.ResponseWriter, r *http.Request) {
	renderPage(w, "dashboard.html", "heating")
}

func assistantPageHandler(w http.ResponseWriter, r *http.Request) {
	renderPage(w, "assistant.html", "assistant")
}

func accountsPageHandler(w http.ResponseWriter, r *http.Request) {
	renderPage(w, "accounts.html", "accounts")
}

func smartClimatePageHandler(w http.ResponseWriter, r *http.Request) {
	renderPage(w, "smartclimate.html", "rooms")
}

func vitochargePageHandler(w http.ResponseWriter, r *http.Request) {
	renderPage(w, "vitocharge.html", "energy")
}

func apiTestPageHandler(w http.ResponseWriter, r *http.Request) {
	renderPage(w, "apitest.html", "apitest")
}

// ============================================================================
// Auth Handlers (Legacy)
// ============================================================================

func loginHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req LoginRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		json.NewEncoder(w).Encode(LoginResponse{
			Success: false,
			Error:   "Invalid request: " + err.Error(),
		})
		return
	}

	// Validate required fields
	if req.Email == "" || req.Password == "" || req.ClientID == "" {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(LoginResponse{
			Success: false,
			Error:   "Email, password, and client ID are required",
		})
		return
	}

	// Test the credentials (always use default client secret)
	testCreds := &Credentials{
		Email:        req.Email,
		Password:     req.Password,
		ClientID:     req.ClientID,
		ClientSecret: defaultClientSecret,
	}

	if err := testCredentials(testCreds); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(LoginResponse{
			Success: false,
			Error:   "Authentication failed: " + err.Error(),
		})
		return
	}

	// Save credentials to keyring
	stored := false
	if err := SaveCredentials(*testCreds); err != nil {
		log.Printf("Warning: Failed to save credentials to keyring: %v\n", err)
		// Continue anyway - credentials are valid
	} else {
		stored = true
		log.Println("Credentials successfully saved to keyring")
	}

	// Update current credentials
	currentCreds = testCreds

	// Reset token to force re-authentication with new credentials
	accessToken = ""
	refreshToken = ""
	tokenExpiry = time.Time{}
	installationIDs = nil

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(LoginResponse{
		Success: true,
		Stored:  stored,
	})
}

func credentialsCheckHandler(w http.ResponseWriter, r *http.Request) {
	response := CredentialsCheckResponse{
		HasCredentials: currentCreds != nil && currentCreds.Email != "",
	}

	if currentCreds != nil {
		response.Email = currentCreds.Email
		response.ClientID = currentCreds.ClientID
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(response)
}

func credentialsDeleteHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost && r.Method != http.MethodDelete {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	if err := DeleteCredentials(); err != nil {
		log.Printf("Warning: Failed to delete credentials from keyring: %v\n", err)
	}

	currentCreds = nil
	accessToken = ""
	refreshToken = ""
	tokenExpiry = time.Time{}
	installationIDs = nil

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]bool{"success": true})
}

// ============================================================================
// Account Management Handlers
// ============================================================================

func accountsHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	store, err := LoadAccounts()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	accounts := make([]AccountResponse, 0, len(store.Accounts))
	for _, acc := range store.Accounts {
		accounts = append(accounts, AccountResponse{
			ID:          acc.ID,
			Name:        acc.Name,
			Email:       acc.Email,
			ClientID:    acc.ClientID,
			Active:      acc.Active,
			HasPassword: acc.Password != "",
		})
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(AccountsListResponse{Accounts: accounts})
}

func accountAddHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req AccountRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(AccountActionResponse{
			Success: false,
			Error:   "Invalid request: " + err.Error(),
		})
		return
	}

	// Validate required fields
	if req.Email == "" || req.Password == "" || req.ClientID == "" {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(AccountActionResponse{
			Success: false,
			Error:   "Email, password, and client ID are required",
		})
		return
	}

	// Test credentials before adding (always use default client secret)
	testCreds := &Credentials{
		Email:        req.Email,
		Password:     req.Password,
		ClientID:     req.ClientID,
		ClientSecret: defaultClientSecret,
	}

	if err := testCredentials(testCreds); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(AccountActionResponse{
			Success: false,
			Error:   "Authentication failed: " + err.Error(),
		})
		return
	}

	// Add account (always use default client secret)
	account := &Account{
		ID:           req.Email, // Use email as ID
		Name:         req.Name,
		Email:        req.Email,
		Password:     req.Password,
		ClientID:     req.ClientID,
		ClientSecret: defaultClientSecret,
		Active:       req.Active,
	}

	if account.Name == "" {
		account.Name = account.Email
	}

	if err := AddAccount(account); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(AccountActionResponse{
			Success: false,
			Error:   "Failed to add account: " + err.Error(),
		})
		return
	}

	// Clear cache to force refresh with new account
	fetchMutex.Lock()
	eventsCache = nil
	lastFetchTime = time.Time{}
	fetchMutex.Unlock()

	log.Printf("Account added: %s (%s)\n", account.Name, account.Email)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(AccountActionResponse{Success: true})
}

func accountUpdateHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req AccountRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(AccountActionResponse{
			Success: false,
			Error:   "Invalid request: " + err.Error(),
		})
		return
	}

	// Get existing account
	existing, err := GetAccount(req.ID)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(AccountActionResponse{
			Success: false,
			Error:   "Account not found: " + err.Error(),
		})
		return
	}

	// Update fields
	if req.Name != "" {
		existing.Name = req.Name
	}
	if req.Password != "" {
		existing.Password = req.Password
	}
	if req.ClientID != "" {
		existing.ClientID = req.ClientID
	}
	// Always use default client secret
	existing.ClientSecret = defaultClientSecret

	if err := UpdateAccount(existing); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(AccountActionResponse{
			Success: false,
			Error:   "Failed to update account: " + err.Error(),
		})
		return
	}

	// Clear token for this account (will re-authenticate with new credentials)
	accountsMutex.Lock()
	delete(accountTokens, existing.ID)
	accountsMutex.Unlock()

	// Clear cache to force refresh
	fetchMutex.Lock()
	eventsCache = nil
	lastFetchTime = time.Time{}
	fetchMutex.Unlock()

	log.Printf("Account updated: %s (%s)\n", existing.Name, existing.Email)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(AccountActionResponse{Success: true})
}

func accountDeleteHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost && r.Method != http.MethodDelete {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(AccountActionResponse{
			Success: false,
			Error:   "Invalid request: " + err.Error(),
		})
		return
	}

	if err := DeleteAccount(req.ID); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(AccountActionResponse{
			Success: false,
			Error:   "Failed to delete account: " + err.Error(),
		})
		return
	}

	// Remove token for this account
	accountsMutex.Lock()
	delete(accountTokens, req.ID)
	accountsMutex.Unlock()

	log.Printf("Account deleted: %s\n", req.ID)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(AccountActionResponse{Success: true})
}

func accountToggleHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req struct {
		ID     string `json:"id"`
		Active bool   `json:"active"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(AccountActionResponse{
			Success: false,
			Error:   "Invalid request: " + err.Error(),
		})
		return
	}

	if err := SetAccountActive(req.ID, req.Active); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(AccountActionResponse{
			Success: false,
			Error:   "Failed to toggle account: " + err.Error(),
		})
		return
	}

	// Clear cache when toggling accounts
	fetchMutex.Lock()
	eventsCache = nil
	lastFetchTime = time.Time{}
	fetchMutex.Unlock()

	log.Printf("Account %s set to active=%v\n", req.ID, req.Active)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(AccountActionResponse{Success: true})
}

func accountFullSyncHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req struct {
		Days int `json:"days"` // Number of days to sync (default: 365)
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Invalid request: " + err.Error(),
		})
		return
	}

	// Default to 365 days if not specified
	if req.Days <= 0 {
		req.Days = 365
	}

	// Check if archiving is enabled
	archiveSettings, err := GetEventArchiveSettings()
	if err != nil || archiveSettings == nil || !archiveSettings.Enabled {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Event archiving is not enabled",
		})
		return
	}

	// Run full sync in background
	go func() {
		log.Printf("Starting full sync for last %d days...\n", req.Days)

		// Get active accounts
		activeAccounts, err := GetActiveAccounts()
		if err != nil {
			log.Printf("Full sync failed: %v\n", err)
			return
		}

		totalEvents := 0
		for _, account := range activeAccounts {
			log.Printf("Full sync for account: %s (%s)\n", account.Name, account.Email)

			// Authenticate
			token, err := ensureAccountAuthenticated(account)
			if err != nil {
				log.Printf("Failed to authenticate account %s: %v\n", account.Email, err)
				continue
			}

			// Fetch and sync all installations
			for _, installationID := range token.InstallationIDs {
				events, err := fetchEventsForInstallationFullSync(installationID, token.AccessToken, account, req.Days)
				if err != nil {
					log.Printf("Full sync error for installation %s: %v\n", installationID, err)
					continue
				}

				// Save to database
				if len(events) > 0 {
					err := SaveEventsToDB(events)
					if err != nil {
						log.Printf("Failed to save events to DB: %v\n", err)
					} else {
						totalEvents += len(events)
						log.Printf("Full sync: saved %d events from installation %s\n", len(events), installationID)
					}
				}
			}
		}

		// Clear cache after full sync
		fetchMutex.Lock()
		eventsCache = nil
		lastFetchTime = time.Time{}
		fetchMutex.Unlock()

		log.Printf("Full sync completed: %d total events processed\n", totalEvents)
	}()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success": true,
		"message": "Full sync started in background",
	})
}

// ============================================================================
// Helper Functions
// ============================================================================
// testCredentials is in auth.go
