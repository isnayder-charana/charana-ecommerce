# Paso 43: adiós a RDS

## Qué hacemos

La tienda ya lee el catálogo de Neon desde el paso 42, y RDS está apagada. Pero apagada no es gratis: AWS sigue cobrando el disco, y **la vuelve a encender sola a los 7 días**. Hoy la borramos para siempre, dejando una copia final por si acaso.

```
infra/terraform/database.tf               # BORRADO: RDS, su firewall y su grupo de parámetros
infra/terraform/variables.tf              # fuera db_password y db_allowed_cidrs
infra/terraform/outputs.tf                # fuera db_host
infra/terraform/terraform.tfvars.example  # fuera las dos variables
infra/terraform/ssm.tf                    # solo comentarios
apps/api/Dockerfile                       # fuera el certificado de RDS
README.md                                 # PostgreSQL (Neon) en el stack, el diagrama y los costos
```

## Las decisiones, una por una

### 1. Borrar con Terraform, no desde la consola

RDS la creó Terraform (paso 29), así que la borra Terraform: basta con quitar `database.tf`. Si la borráramos desde la consola, el estado de Terraform seguiría creyendo que existe y el próximo `plan` intentaría crearla de nuevo.

### 2. Primero hay que quitar la protección

En el paso 29 activamos `deletion_protection`: con ella, AWS rechaza cualquier borrado, venga de donde venga. Es justo lo que queríamos entonces. Ahora hay que quitarla **antes** del `apply`, y para eso la instancia debe estar **encendida**: AWS no deja modificar una RDS apagada.

La quitamos con la CLI y no con Terraform porque así basta un solo `apply`. Con Terraform harían falta dos (uno para poner `deletion_protection = false` y otro para borrar).

### 3. Una copia final

`database.tf` decía `skip_final_snapshot = false` y `final_snapshot_identifier = "charanatech-final"`: al borrar, AWS guarda primero un snapshot con ese nombre. Los datos ya están en Neon y los comparamos en el paso 42, así que es solo una red de seguridad. Cuesta centavos al mes (se cobra lo que ocupan los datos, que son 6 productos). Cuando estés seguro, bórralo (punto 6).

Las copias automáticas diarias (`backup_retention_period = 1`) se borran junto con la instancia.

### 4. El firewall y la IP pública

Con RDS se van también el security group `charanatech-db` (con el puerto 3306 abierto a internet desde el paso 30) y la IP pública de la instancia, que AWS cobra aparte. La VPC por defecto no la creamos nosotros, así que se queda.

### 5. La imagen de la API ya no necesita el certificado de RDS

El `Dockerfile` descargaba la autoridad de RDS para hablar con MySQL por TLS. Neon usa un certificado de una autoridad pública que Node ya conoce, así que esa línea sobra. Como cambia el `Dockerfile`, al fusionar habrá un **Deploy** nuevo: este sí lo apruebas.

## Hazlo en tu PC

Todo en **Git Bash**, **de uno en uno**.

### 0. Encender RDS

```bash
cd /d/Projects/charanatech
aws login --profile charanatech
```

```bash
aws rds start-db-instance --db-instance-identifier charanatech --profile charanatech
```

```bash
aws rds wait db-instance-available --db-instance-identifier charanatech --profile charanatech
```

Tarda unos 5 minutos. Si el primer comando dice que ya está encendida (`InvalidDBInstanceState`), sigue igual con el `wait`.

### 1. Quitar la protección contra borrado

```bash
aws rds modify-db-instance --db-instance-identifier charanatech \
  --no-deletion-protection --apply-immediately \
  --query 'DBInstance.DeletionProtection' --output text --profile charanatech
```

Comprueba que ya no está:

```bash
aws rds describe-db-instances --db-instance-identifier charanatech \
  --query 'DBInstances[0].DeletionProtection' --output text --profile charanatech
```

Debe decir `False`.

### 2. Fusionar el PR y aprobar el Deploy

Fusiona el pull request de este paso y **aprueba** el Deploy cuando lo pida (ya no hay nada que esperar: la imagen nueva solo pierde el certificado que no se usa).

```bash
git switch main
git pull
```

### 3. Limpiar `terraform.tfvars`

Abre `infra/terraform/terraform.tfvars` y borra las líneas `db_allowed_cidrs = ...` y `db_password = ...` (y sus comentarios). Si las dejas, Terraform avisa de variables que no existen.

### 4. Plan y apply

```bash
cd infra/terraform
terraform plan
```

Revisa que **solo** destruya cosas de la base de datos y no cree ni cambie nada:

```
  # aws_db_instance.main will be destroyed
  # aws_db_parameter_group.mysql will be destroyed
  # aws_security_group.db will be destroyed
  # aws_vpc_security_group_ingress_rule.db_mysql["<tu IP>/32"] will be destroyed
  # aws_vpc_security_group_ingress_rule.db_mysql_lambda will be destroyed

Plan: 0 to add, 0 to change, 5 to destroy.
```

(Si en tu `tfvars` tenías varias IPs, habrá una regla `db_mysql` por cada una.) Si aparece **cualquier otra cosa**, para y pégame el plan.

Si todo cuadra, el apply, solo y respondiendo `yes`:

```bash
terraform apply
```

Tarda entre 5 y 15 minutos: AWS saca el snapshot final antes de borrar.

### 5. Comprobar

El snapshot final existe:

```bash
aws rds describe-db-snapshots --db-snapshot-identifier charanatech-final \
  --query 'DBSnapshots[0].[Status,AllocatedStorage]' --output text --profile charanatech
```

Debe decir `available  20`. Y la tienda sigue funcionando (cuando el Deploy haya terminado):

```bash
cd ../..
scripts/smoke-prod.sh
```

Los 7 checks en verde.

### 6. (Más adelante) borrar el snapshot

Cuando lleves unos días sin problemas con Neon:

```bash
aws rds delete-db-snapshot --db-snapshot-identifier charanatech-final --profile charanatech
```

A partir de ahí, MySQL desaparece del todo de la cuenta.

## Qué ganamos

- **≈ USD 18 al mes menos.** La demo pasa a costar unos 30 centavos (las alarmas de CloudWatch).
- Ya no hay un puerto 3306 abierto a internet ni una contraseña de base de datos en `tfvars`.
- Una base que se duerme sola cuando nadie la usa, en vez de una que había que acordarse de apagar.

## Para la entrevista

> "Migré el catálogo de MySQL en RDS a PostgreSQL en Neon sin tocar el dominio: solo cambió el adaptador de salida, gracias a la arquitectura hexagonal. Lo hice en seis pasos, cada uno en su PR: primero local y CI, después Neon sin tráfico, luego un corte con ventana de mantenimiento y verificación de datos, y al final borrar RDS con snapshot final. Bajó el costo de USD 19 a USD 0.30 al mes."
