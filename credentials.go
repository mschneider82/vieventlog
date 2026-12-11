package main

import (
	"fmt"
	"os"
	"path/filepath"
)

const (
	serviceName    = "vicare-event-viewer" // keyring entry from ViEventLog: keep, stored logins depend on it
	credKey        = "credentials"
	accountsKey    = "accounts"        // New key for multiple accounts
	activeAcctsKey = "active-accounts" // New key for active account IDs
)

// CredentialStorage is the interface for credential persistence
type CredentialStorage interface {
	SaveCredentials(creds Credentials) error
	LoadCredentials() (*Credentials, error)
	DeleteCredentials() error
	SaveAccounts(store *AccountStore) error
	LoadAccounts() (*AccountStore, error)
}

var storage CredentialStorage

func init() {
	storage = newCredentialStorage()
}

type Credentials struct {
	Email        string `json:"email"`
	Password     string `json:"password"`
	ClientID     string `json:"clientId"`
	ClientSecret string `json:"clientSecret"`
}

type DeviceSettings struct {
	Name                            string                    `json:"name,omitempty"` // User-defined device name (e.g., "Wohnzimmer TRV", "Klimasensor Bad")
	CompressorRpmMin                int                       `json:"compressorRpmMin,omitempty"`
	CompressorRpmMax                int                       `json:"compressorRpmMax,omitempty"`
	CompressorPowerCorrectionFactor float64                   `json:"compressorPowerCorrectionFactor,omitempty"` // Correction factor for compressor power (default: 1.00)
	ElectricityPrice                float64                   `json:"electricityPrice,omitempty"`                // Electricity price in EUR/kWh for consumption cost calculations (default: 0.30)
	HybridProControl                *HybridProControlSettings `json:"hybridProControl,omitempty"`
	UseAirIntakeTemperatureLabel    *bool                     `json:"useAirIntakeTemperatureLabel,omitempty"` // Override label for primary supply temp (nil = auto-detect, true = Lufteintrittstemperatur, false = Primärkreisvorlauf)
	HasHotWaterBuffer               *bool                     `json:"hasHotWaterBuffer,omitempty"`            // Override spreizung calculation (nil = auto-detect, true = mit HW-Puffer, false = ohne HW-Puffer)
	CyclesPerDayStart               int64                     `json:"cyclesperdaystart,omitempty"`            // Unix timestamp (seconds) for start date of cycles per day calculation
	ShowCyclesPerDay                bool                      `json:"showCyclesPerDay,omitempty"`             // Show/hide cycles per day in dashboard
	ShowRefrigerantVisual           *bool                     `json:"showRefrigerantVisual,omitempty"`        // Show/hide refrigerant circuit visualization (default: true)
	UseOtherRefrigerantPic          *bool                     `json:"useOtherRefrigerantPic,omitempty"`       // use different picture for refrigerant visual (default: false)
	PlantSchema                     string                    `json:"plantSchema,omitempty"`                  // plant diagram type, see plantSchemas ("" = detect automatically)
	ShowDhwSchedule                 *bool                     `json:"showDhwSchedule,omitempty"`              // Show/hide DHW schedule in hot water card (default: true)
	ShowCirculationSchedule         *bool                     `json:"showCirculationSchedule,omitempty"`      // Show/hide DHW circulation pump schedule (default: true)
	ShowApiConsumption              *bool                     `json:"showApiConsumption,omitempty"`           // Show/hide the consumption statistics of the Viessmann API (default: true, #305)
	CompressorSpeedFactor           float64                   `json:"compressorSpeedFactor,omitempty"`        // Factor for the shown compressor speed (default: 1.00; 0.50 if the device reports twice the speed, #308)
}

type HybridProControlSettings struct {
	// Electricity prices in EUR/kWh
	ElectricityPriceLow    float64 `json:"electricityPriceLow"`
	ElectricityPriceNormal float64 `json:"electricityPriceNormal"`

	// Control strategy: "constant" (Konstanttemperatur), "ecological" (Ökologisch), "economic" (Ökonomisch)
	ControlStrategy string `json:"controlStrategy"`

	// Energy factors (primary energy factor)
	HeatPumpEnergyFactor float64 `json:"heatPumpEnergyFactor"` // heating.secondaryHeatGenerator.electricity.energyFactor
	FossilEnergyFactor   float64 `json:"fossilEnergyFactor"`   // heating.secondaryHeatGenerator.fossil.energyFactor

	// Fossil fuel prices in EUR/kWh or EUR/l
	FossilPriceLow    float64 `json:"fossilPriceLow"`
	FossilPriceNormal float64 `json:"fossilPriceNormal"`
}

type RoomSettings struct {
	Name string `json:"name"` // User-defined room name (e.g., "Badezimmer", "Wohnzimmer")
}

type Account struct {
	ID             string                     `json:"id"`   // Unique identifier (email)
	Name           string                     `json:"name"` // User-friendly name
	Email          string                     `json:"email"`
	Password       string                     `json:"password"`
	ClientID       string                     `json:"clientId"`
	ClientSecret   string                     `json:"clientSecret"`
	Active         bool                       `json:"active"`                   // Whether this account is currently active
	DeviceSettings map[string]*DeviceSettings `json:"deviceSettings,omitempty"` // Key: "{installationId}_{deviceId}"
	RoomSettings   map[string]*RoomSettings   `json:"roomSettings,omitempty"`   // Key: "{installationId}:{roomId}"
}

type EventArchiveSettings struct {
	Enabled         bool   `json:"enabled"`         // Whether event archiving is enabled
	RetentionDays   int    `json:"retentionDays"`   // How many days to keep events (e.g., 30, 365)
	RefreshInterval int    `json:"refreshInterval"` // Background refresh interval in minutes (e.g., 60)
	DatabasePath    string `json:"databasePath"`    // Path to SQLite database file
}

type AccountStore struct {
	Accounts             map[string]*Account   `json:"accounts"`                  // Key is account ID
	EventArchiveSettings *EventArchiveSettings `json:"eventArchiveSettings"`      // Global event archive settings
	AISettings           *AISettings           `json:"aiSettings,omitempty"`      // AI assistant settings (LLM providers, MCP)
	WeatherSettings      *WeatherSettings      `json:"weatherSettings,omitempty"` // OpenWeatherMap location and API key for scripts
}

// SaveCredentials stores credentials using the configured storage backend
func SaveCredentials(creds Credentials) error {
	return storage.SaveCredentials(creds)
}

// LoadCredentials retrieves credentials from the configured storage backend
func LoadCredentials() (*Credentials, error) {
	return storage.LoadCredentials()
}

// DeleteCredentials removes credentials from the configured storage backend
func DeleteCredentials() error {
	return storage.DeleteCredentials()
}

// hasAccounts tells whether the account list holds at least one account, active or not
func hasAccounts() bool {
	store, err := LoadAccounts()
	return err == nil && store != nil && len(store.Accounts) > 0
}

// HasStoredCredentials checks if credentials are stored
func HasStoredCredentials() bool {
	creds, err := LoadCredentials()
	return err == nil && creds != nil && creds.Email != ""
}

// --- New Multi-Account Functions ---

// LoadAccounts retrieves all accounts from the configured storage backend
func LoadAccounts() (*AccountStore, error) {
	return storage.LoadAccounts()
}

// SaveAccounts stores all accounts using the configured storage backend
func SaveAccounts(store *AccountStore) error {
	return storage.SaveAccounts(store)
}

// AddAccount adds a new account to the store
func AddAccount(account *Account) error {
	store, err := LoadAccounts()
	if err != nil {
		return err
	}

	// Use email as ID if ID is not set
	if account.ID == "" {
		account.ID = account.Email
	}

	store.Accounts[account.ID] = account
	return SaveAccounts(store)
}

// DeleteAccount removes an account from the store
func DeleteAccount(accountID string) error {
	store, err := LoadAccounts()
	if err != nil {
		return err
	}

	delete(store.Accounts, accountID)
	return SaveAccounts(store)
}

// UpdateAccount updates an existing account
func UpdateAccount(account *Account) error {
	store, err := LoadAccounts()
	if err != nil {
		return err
	}

	if _, exists := store.Accounts[account.ID]; !exists {
		return fmt.Errorf("account %s not found", account.ID)
	}

	store.Accounts[account.ID] = account
	return SaveAccounts(store)
}

// GetAccount retrieves a specific account
func GetAccount(accountID string) (*Account, error) {
	store, err := LoadAccounts()
	if err != nil {
		return nil, err
	}

	account, exists := store.Accounts[accountID]
	if !exists {
		return nil, fmt.Errorf("account %s not found", accountID)
	}

	return account, nil
}

// GetActiveAccounts returns all accounts marked as active
func GetActiveAccounts() ([]*Account, error) {
	store, err := LoadAccounts()
	if err != nil {
		return nil, err
	}

	var activeAccounts []*Account
	for _, account := range store.Accounts {
		if account.Active {
			activeAccounts = append(activeAccounts, account)
		}
	}

	return activeAccounts, nil
}

// --- Device Settings Functions ---

// GetDeviceSettings retrieves settings for a specific device
func GetDeviceSettings(accountID, deviceKey string) (*DeviceSettings, error) {
	account, err := GetAccount(accountID)
	if err != nil {
		return nil, err
	}

	if account.DeviceSettings == nil {
		return nil, fmt.Errorf("no device settings found for device %s", deviceKey)
	}

	settings, exists := account.DeviceSettings[deviceKey]
	if !exists {
		return nil, fmt.Errorf("device settings not found for device %s", deviceKey)
	}

	return settings, nil
}

// SetDeviceSettings stores or updates settings for a specific device
func SetDeviceSettings(accountID, deviceKey string, settings *DeviceSettings) error {
	store, err := LoadAccounts()
	if err != nil {
		return err
	}

	account, exists := store.Accounts[accountID]
	if !exists {
		return fmt.Errorf("account %s not found", accountID)
	}

	if account.DeviceSettings == nil {
		account.DeviceSettings = make(map[string]*DeviceSettings)
	}

	account.DeviceSettings[deviceKey] = settings
	return SaveAccounts(store)
}

// DeleteDeviceSettings removes settings for a specific device
func DeleteDeviceSettings(accountID, deviceKey string) error {
	store, err := LoadAccounts()
	if err != nil {
		return err
	}

	account, exists := store.Accounts[accountID]
	if !exists {
		return fmt.Errorf("account %s not found", accountID)
	}

	if account.DeviceSettings != nil {
		delete(account.DeviceSettings, deviceKey)
		return SaveAccounts(store)
	}

	return nil
}

// SetAccountActive sets the active status of an account
func SetAccountActive(accountID string, active bool) error {
	store, err := LoadAccounts()
	if err != nil {
		return err
	}

	account, exists := store.Accounts[accountID]
	if !exists {
		return fmt.Errorf("account %s not found", accountID)
	}

	account.Active = active
	return SaveAccounts(store)
}

// --- Event Archive Settings Functions ---

// GetEventArchiveSettings retrieves the global event archive settings
func GetEventArchiveSettings() (*EventArchiveSettings, error) {
	store, err := LoadAccounts()
	if err != nil {
		return nil, err
	}

	if store.EventArchiveSettings == nil {
		// Return default settings if not configured
		// Use VICARE_CONFIG_DIR or /config for database path (Docker-friendly)
		configDir := os.Getenv("VICARE_CONFIG_DIR")
		if configDir == "" {
			// Check if /config exists (Docker), otherwise use current directory
			if _, err := os.Stat("/config"); err == nil {
				configDir = "/config"
			} else {
				configDir = "."
			}
		}
		dbPath := filepath.Join(configDir, "viessmann_events.db")

		return &EventArchiveSettings{
			Enabled:         false,
			RetentionDays:   30,
			RefreshInterval: 60,
			DatabasePath:    dbPath,
		}, nil
	}

	return store.EventArchiveSettings, nil
}

// SetEventArchiveSettings updates the global event archive settings
func SetEventArchiveSettings(settings *EventArchiveSettings) error {
	store, err := LoadAccounts()
	if err != nil {
		return err
	}

	store.EventArchiveSettings = settings
	return SaveAccounts(store)
}
