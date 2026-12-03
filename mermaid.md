# Asset Management System: design diagrams

Mermaid diagrams of the app as it is built today. [plan.md](plan.md) has the full design with every rule; these diagrams show it at a glance. GitHub and GitLab render them directly. VS Code needs a Mermaid preview extension, such as "Markdown Preview Mermaid Support".

1. [System overview](#1-system-overview)
2. [Startup and modules](#2-startup-and-modules)
3. [Data model](#3-data-model)
4. [Backend classes](#4-backend-classes)
5. [DTOs and validation](#5-dtos-and-validation)
6. [How a request is handled](#6-how-a-request-is-handled)
7. [Editing an asset (optimistic locking)](#7-editing-an-asset-optimistic-locking)
8. [Deleting an asset (soft delete)](#8-deleting-an-asset-soft-delete)
9. [Web UI states](#9-web-ui-states)
10. [Tests](#10-tests)

## 1. System overview

One NestJS process serves the web page, Swagger UI and the REST API, and stores everything in one SQLite file.

```mermaid
flowchart LR
    subgraph Browser
        PAGE["Asset page<br/>public/index.html, app.js, styles.css"]
        DOCS["Swagger UI page"]
    end
    CURL["curl and other API clients"]

    subgraph App["NestJS app on Express (PORT, default 3000)"]
        STATIC["Static files<br/>public/ served at /"]
        SWAGGER["SwaggerModule<br/>/docs"]
        PIPES["/api prefix<br/>global ValidationPipe"]
        subgraph CatMod["CategoriesModule"]
            CC["CategoriesController<br/>/api/categories"]
            CS["CategoriesService"]
        end
        subgraph AssetMod["AssetsModule"]
            AC["AssetsController<br/>/api/assets"]
            AS["AssetsService"]
        end
        ERRS["common/sqlite-errors.ts<br/>maps constraint errors"]
        ORM["TypeORM repositories<br/>Category, Asset"]
    end

    DB[("SQLite via better-sqlite3<br/>DB_PATH, default data/assets.sqlite")]

    PAGE -- "GET /" --> STATIC
    DOCS -- "GET /docs" --> SWAGGER
    PAGE -- "fetch /api/..." --> PIPES
    DOCS -- "Try it out" --> PIPES
    CURL --> PIPES
    PIPES --> CC
    PIPES --> AC
    CC --> CS
    AC --> AS
    CS --> ORM
    AS --> ORM
    CS -.-> ERRS
    AS -.-> ERRS
    ORM --> DB
```

## 2. Startup and modules

`main.ts` builds the app and `configureApp()` applies the app-wide settings. The e2e tests call `configureApp()` too, because they do not run `main.ts`. The two feature modules do not import each other: each one registers the other's entity with `forFeature`, so that it can read that table.

```mermaid
flowchart TB
    subgraph MAIN["src/main.ts: bootstrap()"]
        direction TB
        M1["NestFactory.create(AppModule)"] --> M2["configureApp(app)"]
        M2 --> M3["SwaggerModule.setup('docs')"]
        M3 --> M4["app.listen(PORT ?? 3000)"]
    end

    subgraph SETUP["src/app.setup.ts: configureApp()"]
        direction TB
        S1["setGlobalPrefix('api')"]
        S2["ValidationPipe<br/>whitelist, forbidNonWhitelisted, transform"]
        S3["useStaticAssets(public/)"]
    end

    subgraph MODS["src/app.module.ts: AppModule imports"]
        direction TB
        TORM["TypeOrmModule.forRootAsync<br/>better-sqlite3, DB_PATH, synchronize: true<br/>creates the data/ folder if needed"]
        CATM["CategoriesModule<br/>forFeature: Category, Asset"]
        ASSM["AssetsModule<br/>forFeature: Asset, Category"]
    end

    M1 --> MODS
    M2 --> SETUP
    CATM --> SEED["CategoriesService.onApplicationBootstrap()<br/>adds LAP, DSK, MON, PHN, PRN<br/>when the table is empty"]
    E2E["test/create-test-app.ts<br/>e2e tests, DB_PATH :memory:"] -. "also calls" .-> SETUP
```

## 3. Data model

Each asset belongs to exactly one category. A category that any asset has used, including a soft-deleted asset, cannot be deleted. The serial number is unique only among assets that are not deleted, so a deleted asset's serial number can be used again.

```mermaid
erDiagram
    CATEGORIES ||--o{ ASSETS : "categoryCode, ON DELETE RESTRICT"
    CATEGORIES {
        varchar(10) code PK "2-10 uppercase letters or digits, cannot be changed"
        varchar(50) name UK "max 50"
    }
    ASSETS {
        integer assetId PK "auto-increment, read-only"
        varchar(100) serialNumber UK "unique among rows that are not deleted"
        varchar(10) categoryCode FK "must be an existing category"
        varchar(500) description "nullable"
        varchar(100) brand
        varchar(100) location
        integer version "starts at 1, goes up by 1 on every change"
        datetime createdAt
        datetime updatedAt
        datetime deletedAt "soft delete, null while active, never sent to clients"
    }
```

## 4. Backend classes

Controllers only route requests. The services hold the rules and talk to the database through TypeORM repositories.

```mermaid
classDiagram
    direction LR

    class CategoriesController {
        +create(CreateCategoryDto) Category
        +findAll() Category[]
        +findOne(code) Category
        +update(code, UpdateCategoryDto) Category
        +remove(code) void
    }
    note for CategoriesController "POST, GET, GET :code, PATCH :code, DELETE :code under /api/categories"

    class CategoriesService {
        <<OnApplicationBootstrap>>
        +onApplicationBootstrap()
        +seedDefaults()
        +create(CreateCategoryDto) Category
        +findAll() Category[]
        +findOne(code) Category
        +update(code, UpdateCategoryDto) Category
        +remove(code) void
        -mapDatabaseError(error)
    }

    class AssetsController {
        +create(CreateAssetDto) Asset
        +findAll() Asset[]
        +findOne(assetId) Asset
        +update(assetId, UpdateAssetDto) Asset
        +remove(assetId, DeleteAssetQueryDto) void
    }
    note for AssetsController "POST, GET, GET :assetId, PATCH :assetId, DELETE :assetId?version=N under /api/assets"

    class AssetsService {
        +create(CreateAssetDto) Asset
        +findAll() Asset[]
        +findOne(assetId) Asset
        +update(assetId, UpdateAssetDto) Asset
        +remove(assetId, version) void
        -getCategoryOrFail(categoryCode) Category
        -versionConflict() ConflictException
        -versionConflictOrNotFound() HttpException
        -duplicateSerialNumber(serialNumber) ConflictException
        -mapDatabaseError(error, input)
    }

    class Category {
        <<entity>>
        +code: string
        +name: string
    }

    class Asset {
        <<entity>>
        +assetId: number
        +serialNumber: string
        +categoryCode: string
        +category: Category
        +description: string or null
        +brand: string
        +location: string
        +version: number
        +createdAt: Date
        +updatedAt: Date
        +deletedAt: Date or null
    }

    class sqliteErrors {
        <<module>>
        +isUniqueViolation(error) boolean
        +isForeignKeyViolation(error) boolean
    }

    CategoriesController --> CategoriesService : calls
    AssetsController --> AssetsService : calls
    CategoriesService --> Category : Repository
    CategoriesService --> Asset : Repository, counts assets in use
    AssetsService --> Asset : Repository
    AssetsService --> Category : Repository, checks categoryCode
    Asset "*" --> "1" Category : category, loaded eagerly
    CategoriesService ..> sqliteErrors
    AssetsService ..> sqliteErrors
```

## 5. DTOs and validation

The global `ValidationPipe` checks every request body and query string against these classes. A field the class does not declare, such as `assetId`, is rejected with 400.

```mermaid
classDiagram
    direction LR

    class CreateCategoryDto {
        +code: string, IsCategoryCode
        +name: string, required, max 50
    }
    class UpdateCategoryDto {
        +name: string, optional, max 50
    }
    class CreateAssetDto {
        +serialNumber: string, required, max 100
        +categoryCode: string, IsCategoryCode
        +description: string or null, optional, max 500
        +brand: string, required, max 100
        +location: string, required, max 100
    }
    class UpdateAssetDto {
        every CreateAssetDto field optional
        +version: integer, required, min 1
    }
    class DeleteAssetQueryDto {
        +version: integer, required, min 1
    }
    class IsCategoryCode {
        <<decorator>>
        trims and converts to uppercase
        then checks 2-10 letters or digits
    }

    CreateCategoryDto <|-- UpdateCategoryDto : PartialType, without code
    CreateAssetDto <|-- UpdateAssetDto : PartialType, plus version
    CreateCategoryDto ..> IsCategoryCode
    CreateAssetDto ..> IsCategoryCode
```

## 6. How a request is handled

The services check the input before they write anything. The database constraints are a safety net: if two requests race past the same check, the constraint error is mapped to the HTTP error the check would have given.

```mermaid
flowchart LR
    REQ["HTTP request to /api/..."] --> PIPE["Pipes<br/>ValidationPipe (global)<br/>ParseIntPipe on :assetId"]
    PIPE -- fail --> F1["400<br/>invalid body or query, unknown field,<br/>ID not a number"]
    PIPE -- pass --> CTRL["Controller calls the service"]
    CTRL --> SVC["Service checks before writing"]
    SVC -- fail ---> F2["404: asset or category not found<br/>400: unknown categoryCode in the body<br/>409: duplicate serial number, code or name,<br/>stale version, category still in use"]
    SVC -- pass --> WRITE["Repository write<br/>insert, guarded update, softDelete, delete"]
    WRITE -- ok --> OK["200 OK, 201 Created or 204 No Content"]
    WRITE -- "constraint error from a race" --> F4["common/sqlite-errors.ts<br/>UNIQUE: 409<br/>FOREIGN KEY: 400 for assets, 409 for categories"]
    WRITE -- "guarded write matched no row" --> F3["Re-read the asset<br/>404 if it is gone<br/>409 with currentVersion if it is at another version"]
```

## 7. Editing an asset (optimistic locking)

The client sends back the `version` it last read. If someone else has changed the asset since, the update is refused with a 409 that includes `currentVersion`, and nothing changes. The version is checked twice: once after the asset is loaded, and again in the `WHERE` clause of the `UPDATE`, which catches a change made between the check and the write.

```mermaid
sequenceDiagram
    actor U as User
    participant B as Browser (app.js)
    participant C as AssetsController
    participant S as AssetsService
    participant D as SQLite

    Note over B,D: Replies go back through the controller. Nest turns a thrown exception into the error response.
    U->>B: Click Edit on a row
    B->>B: openDialog(asset), remember assetId and version
    Note over B: Save stays disabled until a field changes
    U->>B: Change a field, click Save
    B->>B: validateForm(), nothing is sent if a field is invalid
    B->>C: PATCH /api/assets/1, body has the five fields and version 1
    C->>S: update(1, dto)
    S->>D: findOneBy assetId 1, deleted rows are skipped
    alt not found
        S-->>B: 404
    else version is not 1 any more
        S-->>B: 409 with currentVersion
    else duplicate serial number or unknown category
        S-->>B: 409 or 400
    else checks pass
        S->>D: UPDATE ... WHERE assetId = 1 AND version = 1 AND deletedAt IS NULL
        Note right of D: TypeORM also sets version = version + 1 and updatedAt
        alt no row matched, changed or deleted meanwhile
            S->>D: Re-read the asset
            S-->>B: 404, or 409 with currentVersion
        else row updated
            S->>D: findOneBy assetId 1
            S-->>B: 200, the asset at version 2
        end
    end
    alt 200
        B->>B: Close the dialog, reload the table
    else 404 or 409
        B->>B: Keep the dialog open, show the message, reload the table
    else 400
        B->>B: Keep the dialog open, show the API messages, one per line
    end
```

## 8. Deleting an asset (soft delete)

A delete is one guarded statement that sets `deletedAt` and keeps the row. The asset then disappears from every asset route, but its category stays in use.

```mermaid
sequenceDiagram
    actor U as User
    participant B as Browser (app.js)
    participant C as AssetsController
    participant S as AssetsService
    participant D as SQLite

    U->>B: Click Delete on a row
    B->>U: confirm("Delete asset SN-001?")
    U->>B: OK
    B->>C: DELETE /api/assets/1?version=1, the version the table shows
    C->>S: remove(1, 1)
    S->>D: softDelete WHERE assetId = 1 AND version = 1 AND deletedAt IS NULL
    alt row matched
        Note right of D: deletedAt is set and version goes up, the row is kept
        S-->>B: 204
        B->>B: Reload the table
    else no row matched
        S->>D: Re-read the asset
        S-->>B: 404 already deleted, or 409 with currentVersion
        B->>B: Reload the table, show a red banner
    end
```

## 9. Web UI states

The page is one table and one `<dialog>`, used both for adding and for editing an asset. Categories are managed in Swagger UI or through the API, not on this page.

```mermaid
stateDiagram-v2
    Loading : Loading the table
    Table : Table of assets
    Dialog : Add or Edit dialog open
    Saving : Request in flight, Save disabled
    Deleting : DELETE request in flight

    [*] --> Loading
    Loading --> Table : GET /api/assets
    Table --> Dialog : Add new or Edit
    Dialog --> Dialog : invalid fields
    Dialog --> Saving : Save
    Saving --> Dialog : 400, 404 or 409
    Saving --> Loading : 200 or 201
    Dialog --> Table : Cancel or Esc
    Table --> Deleting : Delete, confirm()
    Deleting --> Loading : 204, 404 or 409

    note right of Dialog
        Add new opens an empty form.
        Edit fills the form and remembers the version.
        Categories are reloaded each time it opens.
        When editing, Save is disabled until a field changes.
        Invalid fields show errors and nothing is sent.
        A 400, 404 or 409 keeps it open with the message.
    end note
    note left of Deleting
        A 404 or 409 shows a red banner
        above the reloaded table.
    end note
```

## 10. Tests

Three layers, each with its own command. None of them touch `data/assets.sqlite`: the e2e and UI tests run on an in-memory database.

```mermaid
flowchart LR
    subgraph Vitest
        UNIT["Unit tests: npm test<br/>src/**/*.spec.ts, beside the code"]
        E2E["e2e tests: npm run test:e2e<br/>test/*.e2e-spec.ts, supertest"]
    end
    subgraph PW["Playwright: npm run test:ui"]
        UIT["UI tests<br/>test/ui/*.ui.ts<br/>installed Edge and Playwright's Firefox"]
    end
    BACKUP["test/ui-check.mjs<br/>older backup, no npm script<br/>headless Edge or Chrome over DevTools"]

    UNIT --> SVCS["CategoriesService, AssetsService<br/>with mocked repositories"]
    E2E --> TESTAPP["createTestApp()<br/>real AppModule + configureApp()<br/>DB_PATH :memory:"]
    UIT --> DIST["node dist/main.js<br/>UI_PORT 3999, DB_PATH :memory:<br/>reset through the API before each test"]
    BACKUP --> DIST2["node dist/main.js<br/>a free port, DB_PATH :memory:"]
```
