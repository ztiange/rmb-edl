# 两个通道共用同一份运行镜像：JRE 21 + fat jar。
# 构建上下文是仓库根目录，JAR 由 scripts/rmb-release.sh 先构建并拷入 deploy/.build/。
# 通道差异（端口、审计文件、是否播种）由 compose 的环境变量与命令参数注入，不入镜像。
FROM eclipse-temurin:21-jre-jammy

WORKDIR /app
RUN groupadd -r rmb && useradd -r -g rmb rmb

# 运行副本：jar 在镜像内固定，不被外部构建重写（嵌套 jar 懒加载问题见 scripts/rmb-dev.sh 注释）。
ARG JAR_FILE
COPY ${JAR_FILE} /app/rmb.jar

# 审计与数据目录：compose 挂卷持久化。
RUN mkdir -p /app/logs /app/data && chown -R rmb:rmb /app
USER rmb

# hibernate.auto_quote_keyword 与开发运行一致（user 等保留字列）。
ENTRYPOINT ["java", "-Dhibernate.auto_quote_keyword=true", "-jar", "/app/rmb.jar"]
