# Hi Lab Academy (Node + SQLite)

## Requisito

Este proyecto **no funciona abriendo los HTML con doble clic** (modo `file://`). Debes correr el servidor en `localhost`.

Necesitas **Node.js con npm** instalado en tu máquina. (En Cursor a veces hay Node embebido pero **sin npm**.)

## Ejecutar

```bash
npm install
npm run init-db
npm start
```

Abrir:

- `http://localhost:3000/` (sitio; menú **Proyectos** y **Acceder** enlazan a la plataforma)
- `http://localhost:3000/login` (acceso; tras login vas a **Proyectos**)
- `http://localhost:3000/proyectos.html` (perfil: pestañas Proyectos / Mi info; tabla con enlace **Ver**)
- `http://localhost:3000/proyecto-detalle.html?id=1` (detalle por ID de proyecto)
- `http://localhost:3000/dashboard` (Academy; barra lateral **Proyectos**)
- `http://localhost:3000/admin` (admin; enlace **Proyectos** en cabecera)

## Credenciales demo (seed)

- Admin: `admin@hilabacademy.com` / `Admin123!`
- Usuario: `usuario@hilabacademy.com` / `Usuario123!`

