# ViCockpit auf Kubernetes

Manifeste für ViCockpit (früher ViEventLog) mit Traefik-Ingress und TLS über cert-manager.

## Voraussetzungen

- Kubernetes-Cluster mit `kubectl`
- Traefik als Ingress-Controller
- cert-manager mit einem ClusterIssuer (in `ingress.yaml`: `letsencrypt-prod`)

## Installation

```bash
kubectl create namespace vicockpit

# Zugangsdaten, siehe secret.yaml.example
kubectl -n vicockpit create secret generic vicockpit-secrets \
  --from-literal=vicare-email='ihre@email.de' \
  --from-literal=vicare-password='ihr-passwort' \
  --from-literal=vicare-client-id='ihre-client-id' \
  --from-literal=basic-auth-user='admin' \
  --from-literal=basic-auth-password='geheim123'

# Host in ingress.yaml anpassen (vicockpit.example.com), dann:
kubectl -n vicockpit apply -f pvc.yaml -f deployment.yaml -f service.yaml -f ingress.yaml
```

Danach ist ViCockpit unter dem eingetragenen Host erreichbar. Weitere Konten lassen sich auf der Seite „Konten & Daten" anlegen; sie liegen wie die Datenbank auf dem Volume unter `/config`.

## Eigene Anpassungen ohne Änderung der Dateien

Namespace, Host, Image und Speicherklasse lassen sich mit einer eigenen `kustomization.yaml` in diesem Ordner setzen. Sie ist von git ausgenommen, wie `secret.yaml`.

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: vicockpit
resources:
  - pvc.yaml
  - deployment.yaml
  - service.yaml
  - ingress.yaml
images:
  - name: ghcr.io/mschneider82/vicockpit
    newTag: latest                     # oder eine feste Version
patches:
  - target: { kind: Ingress, name: vicockpit }
    patch: |-
      - { op: replace, path: /spec/rules/0/host, value: vicockpit.meine-domain.de }
      - { op: replace, path: /spec/tls/0/hosts/0, value: vicockpit.meine-domain.de }
  - target: { kind: PersistentVolumeClaim, name: vicockpit-pvc }
    patch: |-
      - { op: add, path: /spec/storageClassName, value: longhorn }
```

```bash
kubectl apply -k .
```

## Hinweise

- Eine Replik, Strategie `Recreate`: die SQLite-Datenbank verträgt keinen zweiten Prozess.
- Das Image baut die GitHub-Pipeline bei jedem Release (`.github/workflows/docker.yml`).
- Umstieg vom alten Chart (bis v0.0.243 unter `charts/vieventlog`, Image `ghcr.io/mschneider82/vieventlog`): dort `vieventlog` auf 0 Replikas setzen, `accounts.json` und `viessmann_events.db` aus dem alten Volume in das neue kopieren, dann ViCockpit starten. Ein Umbau der Daten ist nicht nötig.
