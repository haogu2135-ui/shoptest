FROM eclipse-temurin:11-jre

WORKDIR /app

RUN groupadd --system shoptest && useradd --system --gid shoptest --create-home shoptest

ARG JAR_FILE=shop-gateway/target/shop-gateway-0.0.1-SNAPSHOT.jar
COPY ${JAR_FILE} /app/app.jar

RUN chown -R shoptest:shoptest /app

USER shoptest

EXPOSE 8080

ENV JAVA_OPTS="-Xms96m -Xmx384m -XX:MaxMetaspaceSize=160m -XX:+UseG1GC -XX:+ExitOnOutOfMemoryError -Dfile.encoding=UTF-8"

ENTRYPOINT ["sh", "-c", "java $JAVA_OPTS -jar /app/app.jar"]
