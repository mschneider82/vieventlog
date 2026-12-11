package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// memoryStorage keeps accounts in memory for handler tests
type memoryStorage struct{ store *AccountStore }

func (m *memoryStorage) SaveCredentials(Credentials) error      { return nil }
func (m *memoryStorage) LoadCredentials() (*Credentials, error) { return nil, nil }
func (m *memoryStorage) DeleteCredentials() error               { return nil }
func (m *memoryStorage) SaveAccounts(store *AccountStore) error { m.store = store; return nil }
func (m *memoryStorage) LoadAccounts() (*AccountStore, error)   { return m.store, nil }

// TestCompressorSpeedFactorSetting stores the speed factor of #308 and reads it back, 1.00 by default
func TestCompressorSpeedFactorSetting(t *testing.T) {
	old := storage
	storage = &memoryStorage{store: &AccountStore{Accounts: map[string]*Account{"a": {ID: "a", Active: true}}}}
	t.Cleanup(func() { storage = old })

	get := func() DeviceSettingsResponse {
		t.Helper()
		rec := httptest.NewRecorder()
		deviceSettingsGetHandler(rec, httptest.NewRequest(http.MethodGet, "/api/device-settings/get?accountId=a&installationId=1&deviceId=0", nil))
		var resp DeviceSettingsResponse
		if err := json.NewDecoder(rec.Body).Decode(&resp); err != nil {
			t.Fatal(err)
		}
		return resp
	}
	set := func(body string) DeviceSettingsResponse {
		t.Helper()
		rec := httptest.NewRecorder()
		deviceSettingsSetHandler(rec, httptest.NewRequest(http.MethodPost, "/api/device-settings/set", strings.NewReader(body)))
		var resp DeviceSettingsResponse
		if err := json.NewDecoder(rec.Body).Decode(&resp); err != nil {
			t.Fatal(err)
		}
		return resp
	}

	if resp := set(`{"accountId":"a","installationId":"1","deviceId":"0","compressorRpmMin":0,"compressorRpmMax":0}`); !resp.Success {
		t.Fatalf("set without factor: %s", resp.Error)
	}
	if resp := get(); resp.CompressorSpeedFactor == nil || *resp.CompressorSpeedFactor != 1 {
		t.Fatalf("default factor = %v, want 1", resp.CompressorSpeedFactor)
	}
	if resp := set(`{"accountId":"a","installationId":"1","deviceId":"0","compressorSpeedFactor":0.5}`); !resp.Success {
		t.Fatalf("set 0.5: %s", resp.Error)
	}
	if resp := get(); resp.CompressorSpeedFactor == nil || *resp.CompressorSpeedFactor != 0.5 {
		t.Fatalf("factor = %v, want 0.5", resp.CompressorSpeedFactor)
	}
	if resp := set(`{"accountId":"a","installationId":"1","deviceId":"0","compressorSpeedFactor":0}`); resp.Success {
		t.Fatal("factor 0 must be refused")
	}
	if resp := get(); *resp.CompressorSpeedFactor != 0.5 {
		t.Fatalf("refused factor must not change the stored one, got %v", *resp.CompressorSpeedFactor)
	}
}
