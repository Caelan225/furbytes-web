# furbytes.xyz

Portfolio de desarrollo de software. Sitio estático (HTML, CSS y un poco de JS), sin frameworks, servido con nginx.

```
index.html      Portada: servicios, stack, proyectos y cómo trabajo
contacto.html   Contacto, clave GPG y preguntas frecuentes
css/ js/ img/   Estilos, menú móvil y favicon
gpg.asc         Clave pública GPG
Dockerfile      Imagen nginx usada por Coolify
```

Probar en local: `docker build -t furbytes-web . && docker run -p 8080:80 furbytes-web`
