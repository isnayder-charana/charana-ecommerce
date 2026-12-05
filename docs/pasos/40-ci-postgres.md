# Paso 40: el CI dice "PostgreSQL" (y la regla de `main` también)

## Qué hacemos

Desde el paso 38 el CI ya levanta PostgreSQL para los tests de integración, pero el check sigue llamándose **"Tests de integración (MySQL y DynamoDB)"**. Lo dejamos así a propósito, y ahora lo arreglamos en dos partes que van juntas:

1. El job del CI pasa a llamarse **"Tests de integración (PostgreSQL y DynamoDB)"**.
2. La regla (*ruleset*) de `main` deja de exigir el check viejo y exige el nuevo.

```
.github/workflows/ci.yml       # nuevo nombre del job de integración
docs/pasos/40-ci-postgres.md   # esta guía
```

## Las decisiones, una por una

### 1. Los checks obligatorios se identifican por su nombre

En el paso 35 configuramos el ruleset de `main` con 4 checks obligatorios. GitHub los identifica por el **nombre** del job (`name:` en el workflow), no por su id (`integration`). Si cambias el nombre:

- El check viejo **nunca vuelve a correr**, así que el ruleset lo espera para siempre: el pull request queda bloqueado con "Expected — Waiting for status to be reported".
- El check nuevo corre y sale en verde, pero a la regla le da igual: no lo conoce.

Por eso en el paso 38 no lo renombramos: habría bloqueado ese pull request por una razón que no tenía nada que ver con la base de datos.

### 2. El orden importa

1. Primero el pull request: así el check con el nombre nuevo **corre una vez** y GitHub lo ofrece en la lista al editar la regla.
2. Luego la regla: quitas el viejo y agregas el nuevo.
3. Al final, fusionas.

Si cambiaras la regla antes, el check nuevo no aparecería en la lista (nunca ha corrido), y los demás pull requests que estuvieran abiertos quedarían bloqueados.

### 3. ¿Y las guías viejas?

`docs/pasos/35-ci-en-pull-requests.md` sigue diciendo "MySQL": es una bitácora de lo que hicimos ese día, como un historial de commits. La foto actual del proyecto está en el README, que actualizamos en el paso 43.

## Hazlo en tu PC

Esta vez casi todo es en GitHub, en el navegador.

### 1. Ver el pull request bloqueado

Abre el pull request del paso 40. Cuando termine el CI verás:

- **Tests de integración (PostgreSQL y DynamoDB)**: en verde.
- **Tests de integración (MySQL y DynamoDB)**: *Expected — Waiting for status to be reported* (y "Required").

El botón de fusionar está bloqueado. Es justo lo que explicamos arriba.

### 2. Cambiar la regla de `main`

1. En el repo: **Settings → Rules → Rulesets → main**.
2. En **Require status checks to pass**, quita `Tests de integración (MySQL y DynamoDB)` con la papelera.
3. **Add checks**, escribe `PostgreSQL` y elige `Tests de integración (PostgreSQL y DynamoDB)`.
4. Comprueba que quedan 4 checks: `Formato, lint, tipos y tests`, `Tests de integración (PostgreSQL y DynamoDB)`, `Terraform (formato y validación)` e `Imágenes Docker (API y workers)`.
5. **Save changes**.

Si tienes instalada la CLI de GitHub (`gh`), puedes comprobarlo desde Git Bash:

```bash
gh api repos/isnayder-charana/charana-ecommerce/rulesets \
  --jq '.[] | select(.name == "main") | .id' \
  | xargs -I{} gh api repos/isnayder-charana/charana-ecommerce/rulesets/{} \
  --jq '.rules[] | select(.type == "required_status_checks") | .parameters.required_status_checks[].context'
```

Esperado: los 4 nombres, con "PostgreSQL".

### 3. Fusionar

Vuelve al pull request y recarga: el check viejo desaparece de la lista y el botón de fusionar se activa.

Cuando fusiones, **rechaza el Deploy** como en los pasos 38 y 39: producción sigue en RDS hasta el paso 42.

### 4. Actualizar tu PC

```bash
cd /d/Projects/charanatech
git switch main
git pull
```

No hay nada más que correr: este paso no cambia código.

## Qué aprendimos

- Los checks obligatorios de un ruleset van por nombre: renombrar un job sin tocar la regla bloquea los pull requests.
- Para cambiarlo sin bloquear nada: primero que el check nuevo corra, después la regla, al final fusionar.
